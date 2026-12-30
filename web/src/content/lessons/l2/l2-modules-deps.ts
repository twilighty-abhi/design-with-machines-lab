import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const exercisePrompt = md(
  "Write `ParseRequires(gomod string) []Require`, which returns the `require` directives of a go.mod file in the order they appear. Handle both forms:",
  fence(`require golang.org/x/text v0.21.0

require (
	github.com/google/uuid v1.6.0
	golang.org/x/net v0.33.0 // indirect
)`, 'text'),
  "`Indirect` is true when the line's `//` comment is `indirect`, possibly followed by more notes after a `;` (as in `// indirect; tagx:ignore`). Lines in other blocks (`replace (`, `exclude (`, `tool (`) and other directives (`module`, `go`, `toolchain`, `tool`) must be ignored. A file with no requirements returns `nil`.",
)

export const lesson: Lesson = {
  id: 'l2-modules-deps',
  moduleId: 'l2-m16-modules',
  title: 'Adding and upgrading dependencies',
  minutes: 14,
  glossary: ['go-mod', 'go-sum', 'go-mod-tidy', 'module-cache', 'goproxy', 'gosumdb', 'tool-directive'],
  objectives: [
    'Read a go.mod file: module path, go line, direct and indirect requirements',
    'Add, upgrade, downgrade and remove dependencies with go get, and clean up with go mod tidy',
    'Explain what go.sum records and how it protects every build',
    'Inspect a module graph with go list -m, go mod why and go mod graph',
  ],
  skills: ['fundamentals', 'production'],
  intro: md(
    "A **module** is a tree of packages versioned and released together, described by a `go.mod` file at its root. Your project is the **main module**; every other module it needs is a **dependency**, required at a specific semantic version. There's no separate package manager: the go command reads `go.mod`, downloads what's needed through a **module proxy**, and verifies every download against `go.sum`.",
    "Two commands do almost all the work. `go get` changes requirements (add, upgrade, downgrade, remove). `go mod tidy` makes `go.mod` and `go.sum` match what your code actually imports. Builds are **reproducible** because `go.mod` pins exact versions, and **tamper-evident** because `go.sum` pins exact content hashes.",
  ),
  analogy: md(
    "`go.mod` is a recipe's ingredient list with exact brands and batch numbers (\"golang.org/x/text, batch v0.21.0\"). `go.sum` is the list of tamper seals: for each batch, the fingerprint it had the first time anyone checked. `go get` edits the ingredient list; `go mod tidy` crosses off ingredients the recipe no longer uses and adds the ones it now does; and if a delivery's seal doesn't match the fingerprint, the kitchen refuses to cook.",
  ),
  visual: {
    spec: { kind: 'modgraph', props: { preset: 'quote' } },
    caption: md(
      "What `go get` changes: tick `go get rsc.io/sampler@v1.3.1` and the main go.mod gains a requirement, so MVS now reaches sampler v1.3.1 and selects it over the v1.3.0 that `rsc.io/quote` asks for. Nothing else moves: the build list changes only when some go.mod in the graph changes. `go list -m all` prints the result.",
    ),
  },
  internals: md(
    "### Reading go.mod",
    fence(`module example.com/hello          // this module's path: the import path prefix of its packages

go 1.27                           // minimum Go version (covered in the next lesson)

require golang.org/x/text v0.21.0 // a direct dependency at an exact version

require (
	golang.org/x/mod v0.8.0 // indirect
)`, 'text'),
    "A requirement marked `// indirect` is a module none of the main module's packages import directly; it is needed by a dependency (or pins a higher version than a dependency asks for). In modules declaring `go 1.17` or later, `go.mod` lists every module needed to build the main module's packages, with indirect ones in a separate block. **Go 1.27:** for modules declaring `go 1.27` or later, `go mod tidy` merges stray require blocks so the file has at most two: direct and indirect.",
    "### Recorded session (real output from go1.27.5; the sandbox has no network, and the `[...]` versions were the latest at recording time)",
    fence(`$ go mod init example.com/hello
go: creating new go.mod: module example.com/hello

$ go build .        # main.go imports golang.org/x/text/language
main.go:6:2: no required module provides package golang.org/x/text/language; to add it:
	go get golang.org/x/text/language

$ go get golang.org/x/text@v0.14.0
go: downloading golang.org/x/text v0.14.0
go: added golang.org/x/text v0.14.0

$ go list -m -u all       # [newer versions available]
example.com/hello
golang.org/x/mod v0.8.0 [v0.44.0]
golang.org/x/sys v0.5.0 [v0.51.0]
golang.org/x/text v0.14.0 [v0.45.0]
golang.org/x/tools v0.6.0 [v0.54.0]

$ go get golang.org/x/text@v0.21.0
go: downloading golang.org/x/text v0.21.0
go: upgraded golang.org/x/text v0.14.0 => v0.21.0

$ go mod why -m golang.org/x/text
# golang.org/x/text
example.com/hello
golang.org/x/text/language

$ go get golang.org/x/text@none
go: removed golang.org/x/text v0.21.0`, 'text'),
    "### go.sum",
    "Each module version gets two lines: a hash of the whole module's files and a hash of just its `go.mod` (`/go.mod`), which is all the go command needs for modules it only has to *read the requirements of*:",
    fence(`golang.org/x/text v0.21.0 h1:zyQAAkrwaneQ066sspRyJaG9VNi/YJ1NfzcGB3hZ/qo=
golang.org/x/text v0.21.0/go.mod h1:4IBbMaMmOPCJ8SecivzSH54+73PCFmPWxNTLm+vZkEQ=`, 'text'),
    "The first time a module version is downloaded and isn't in `go.sum`, the go command checks it against the public **checksum database** (`sum.golang.org`, configured by `GOSUMDB`), so everyone in the world gets the same bits for the same version. After that, every download is checked against `go.sum`; a mismatch stops the build:",
    fence(`verifying golang.org/x/text@v0.21.0: checksum mismatch
	downloaded: h1:zyQAAkrwaneQ066sspRyJaG9VNi/YJ1NfzcGB3hZ/qo=
	go.sum:     h1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=

SECURITY ERROR
This download does NOT match an earlier download recorded in go.sum.`, 'text'),
    "Downloads go through `GOPROXY` (by default `https://proxy.golang.org,direct`). For private code, set `GOPRIVATE=example.com/yourorg/*` so those modules are fetched directly and not looked up in the public checksum database.",
  ),
  deepDive: md(
    "### Everyday commands",
    "- `go get example.com/m@v1.4.2`: require exactly that version (upgrading or downgrading).\n- `go get example.com/m@latest`: the latest release.\n- `go get -u ./...`: upgrade the dependencies of your packages to their latest minor/patch versions; `-u=patch` for patch releases only. Review the diff: it can move many modules at once.\n- `go get example.com/m@none`: remove the requirement (and anything that only it needed).\n- `go mod tidy`: add missing requirements and `go.sum` lines, drop unused ones. Run it before committing.\n- `go list -m all`: the full build list; `-u` shows available upgrades.\n- `go mod graph` / `go mod why -m`: who requires what, and why a module is needed.\n- `go mod verify`: re-hash the module cache against `go.sum`.",
    "Since Go 1.18, `go get` only manages requirements; use `go install example.com/cmd@v1.2.3` to build and install a program. Since Go 1.24, developer tools can be tracked in `go.mod` with `tool` directives (`go get -tool`) and run with `go tool`.",
    "### What goes in version control",
    "Commit **both** `go.mod` and `go.sum`. The module cache (`go env GOMODCACHE`) is a read-only, shared download cache; never edit files in it.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"slices"
	"strings"
)

// The go.mod file of golang.org/x/text v0.14.0, byte for byte.
const textGoMod = \`module golang.org/x/text

go 1.18

require golang.org/x/tools v0.6.0 // tagx:ignore

require (
	golang.org/x/mod v0.8.0 // indirect; tagx:ignore
	golang.org/x/sys v0.5.0 // indirect; tagx:ignore
)
\`

// The matching line from a real go.sum file.
const sumLine = "golang.org/x/text v0.14.0/go.mod h1:18ZOQIKpY8NJVqYksKHtTdi31H5itFRjB5/qKTNYzSU="

// hash1 computes a go.sum "h1:" hash: SHA-256 over a sorted
// list of "sha256(file)  name" lines, base64-encoded.
func hash1(files map[string]string) string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	slices.Sort(names)

	summary := sha256.New()
	for _, name := range names {
		fmt.Fprintf(summary, "%x  %s\\n", sha256.Sum256([]byte(files[name])), name)
	}
	return "h1:" + base64.StdEncoding.EncodeToString(summary.Sum(nil))
}

func main() {
	fields := strings.Fields(sumLine)
	fmt.Println("module: ", fields[0], fields[1])
	fmt.Println("go.sum: ", fields[2])

	got := hash1(map[string]string{"go.mod": textGoMod})
	fmt.Println("computed:", got)
	fmt.Println("verified:", got == fields[2])

	tampered := strings.Replace(textGoMod, "v0.5.0", "v0.4.0", 1)
	bad := hash1(map[string]string{"go.mod": tampered})
	fmt.Println("tampered verified:", bad == fields[2])
}`,
    expectedOutput: `module:  golang.org/x/text v0.14.0/go.mod
go.sum:  h1:18ZOQIKpY8NJVqYksKHtTdi31H5itFRjB5/qKTNYzSU=
computed: h1:18ZOQIKpY8NJVqYksKHtTdi31H5itFRjB5/qKTNYzSU=
verified: true
tampered verified: false`,
  },
  walkthrough: [
    { lines: [11, 22], text: "The real `go.mod` of `golang.org/x/text` v0.14.0, as downloaded from the module proxy. Note its own `// indirect` requirements; the extra `tagx:ignore` note after `;` is a convention of the Go team's release tooling." },
    { lines: [24, 25], text: "The `/go.mod` line that `go get golang.org/x/text@v0.14.0` wrote into a real `go.sum`." },
    { lines: [27, 41], text: "The `h1` algorithm (\"dirhash Hash1\" in the go command's source): hash each file with SHA-256, write `hex  name` lines in sorted name order, hash that summary, base64-encode it. For a module's full hash the file names are `module@version/path` for every file in the module zip; for the `/go.mod` line it's a single file named `go.mod`." },
    { lines: [44, 50], text: "Recomputing the hash from the bytes gives exactly the value in `go.sum`: this download is authentic." },
    { lines: [52, 54], text: "Change one character (`v0.5.0` → `v0.4.0`) and the hash no longer matches. This is the check that produces `SECURITY ERROR` in a real build." },
  ],
  mistakes: [
    {
      title: 'Importing a package without requiring its module',
      wrong: `import "golang.org/x/text/language" // then: go build`,
      right: `go get golang.org/x/text/language   # or: go mod tidy`,
      explanation: md(
        "The go command never silently adds dependencies during a build:",
        fence(`main.go:6:2: no required module provides package golang.org/x/text/language; to add it:
	go get golang.org/x/text/language`, 'text'),
        "`go get` (for one package) or `go mod tidy` (for everything your code imports) records the requirement.",
      ),
    },
    {
      title: 'Editing go.mod by hand, or not committing go.sum',
      wrong: `# go.mod edited manually, go.sum deleted or in .gitignore
$ go build .`,
      right: `$ go mod tidy        # fixes go.mod and go.sum together
$ git add go.mod go.sum`,
      explanation: md(
        "Without the hash lines, the go command refuses to use the module:",
        fence(`main.go:6:2: missing go.sum entry for module providing package golang.org/x/text/language (imported by example.com/hello); to add:
	go get example.com/hello`, 'text'),
        "`go.sum` is not a lock file you can regenerate casually; it's the record that every teammate and CI machine builds the same bits. Commit it.",
      ),
    },
    {
      title: 'Running go get -u ./... and committing without review',
      wrong: `$ go get -u ./...
$ git commit -am "update deps"`,
      right: `$ go list -m -u all          # see what's available
$ go get example.com/m@v1.5.0 # upgrade deliberately
$ go mod tidy && go test ./...`,
      explanation: "`-u` upgrades every dependency of your packages, direct and indirect, to its latest minor version. That's sometimes right, but it can pull in many changes at once. Upgrade deliberately, read changelogs for direct dependencies, and run the tests.",
    },
  ],
  bestPractices: [
    "Run `go mod tidy` before every commit that changes imports, and commit `go.mod` and `go.sum` together.",
    "Upgrade dependencies deliberately (`go get m@version`) and run the tests; use `go list -m -u all` to see what's available.",
    "Keep the checksum database on (the default); use `GOPRIVATE` for private modules instead of turning verification off.",
    "Use `go mod why -m` before adding or keeping a heavy dependency: know why it's there.",
    "Prefer the standard library when it does the job; every dependency is code you ship and must keep updated.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `// indirect` after a requirement in go.mod mean?',
      options: [
        'The module is optional and may be skipped',
        'No package in the main module imports it directly; a dependency needs it',
        'It is downloaded lazily at run time',
        'It is a development-only dependency',
      ],
      answer: 1,
      explanation: "Indirect requirements are modules needed by your dependencies (or pinned to a higher version than they ask for). `go mod tidy` manages the marker.",
    },
    {
      kind: 'mcq',
      prompt: 'What does go.sum contain?',
      options: [
        'The list of direct dependencies and their versions',
        'Cryptographic hashes of each module version\'s content and go.mod file, used to verify downloads',
        'A cache of compiled packages',
        'Licence information for each dependency',
      ],
      answer: 1,
      explanation: "`go.mod` says *which* versions; `go.sum` says what their bytes must hash to. A mismatch is a `SECURITY ERROR`.",
    },
    {
      kind: 'findbug',
      prompt: 'A teammate\'s CI build fails with `missing go.sum entry`. Which line in their `.gitignore` is the problem?',
      code: `# binaries
/bin/
*.exe
# dependency files
go.sum
# editor
.vscode/`,
      bugLines: [5],
      explanation: "`go.sum` must be committed: without it, builds can't verify dependencies and refuse to use them.",
    },
    {
      kind: 'mcq',
      prompt: 'You stop importing `github.com/pkg/errors` everywhere in your module. Which command removes it from go.mod?',
      options: ['`go build ./...`', '`go mod tidy`', '`go mod verify`', '`go clean -modcache`'],
      answer: 1,
      explanation: "`go mod tidy` removes requirements no package needs and adds missing ones. (`go get github.com/pkg/errors@none` would also work.) Builds never edit go.mod by themselves.",
    },
  ],
  exercises: [
    {
      id: 'l2-modules-deps-ex1',
      title: 'Read the requirements of a go.mod file',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: exercisePrompt,
      starter: `package main

import (
	"fmt"
	"strings"
)

type Require struct {
	Path     string
	Version  string
	Indirect bool
}

// ParseRequires returns the require directives of a go.mod file, in order.
func ParseRequires(gomod string) []Require {
	// TODO: walk the lines with strings.Split(gomod, "\\n")
	_ = strings.TrimSpace
	return nil
}

func main() {
	gomod := \`module example.com/hello

go 1.27

require golang.org/x/text v0.21.0

require (
	github.com/google/uuid v1.6.0 // indirect
)
\`
	for _, r := range ParseRequires(gomod) {
		fmt.Println(r.Path, r.Version, r.Indirect)
	}
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

type Require struct {
	Path     string
	Version  string
	Indirect bool
}

// ParseRequires returns the require directives of a go.mod file, in order.
func ParseRequires(gomod string) []Require {
	var reqs []Require
	inBlock := false
	for _, line := range strings.Split(gomod, "\\n") {
		line = strings.TrimSpace(line)
		comment := ""
		if i := strings.Index(line, "//"); i >= 0 {
			comment = line[i+2:]
			line = strings.TrimSpace(line[:i])
		}
		switch {
		case line == "require (":
			inBlock = true
			continue
		case inBlock && line == ")":
			inBlock = false
			continue
		case inBlock:
			// a requirement inside the block
		case strings.HasPrefix(line, "require "):
			line = strings.TrimPrefix(line, "require ")
		default:
			continue
		}
		f := strings.Fields(line)
		if len(f) != 2 {
			continue
		}
		reqs = append(reqs, Require{Path: f[0], Version: f[1], Indirect: isIndirect(comment)})
	}
	return reqs
}

// isIndirect reports whether a go.mod line comment marks an indirect
// dependency: "indirect", possibly followed by "; other notes".
func isIndirect(comment string) bool {
	for _, part := range strings.Split(comment, ";") {
		if strings.TrimSpace(part) == "indirect" {
			return true
		}
	}
	return false
}

func main() {
	gomod := \`module example.com/hello

go 1.27

require golang.org/x/text v0.21.0

require (
	github.com/google/uuid v1.6.0 // indirect
)
\`
	for _, r := range ParseRequires(gomod) {
		fmt.Println(r.Path, r.Version, r.Indirect)
	}
}`,
      hints: [
        "Process line by line. First split off any `//` comment, then trim spaces from what's left.",
        "Track one boolean: are we inside a `require (` block? A `)` ends it. Outside a block, only lines starting with `require ` count; everything else is skipped.",
        "For a requirement, `strings.Fields` gives `[path version]`. For the comment, split on `;` and check whether any trimmed part equals `indirect`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestParseRequires(t *testing.T) {
	cases := []struct {
		name  string
		gomod string
		want  []Require
	}{
		{"single line", "module m\\n\\ngo 1.27\\n\\nrequire golang.org/x/text v0.21.0\\n",
			[]Require{{"golang.org/x/text", "v0.21.0", false}}},
		{"no requires", "module m\\n\\ngo 1.27\\n", nil},
		{"golang.org/x/text v0.14.0", \`module golang.org/x/text

go 1.18

require golang.org/x/tools v0.6.0 // tagx:ignore

require (
	golang.org/x/mod v0.8.0 // indirect; tagx:ignore
	golang.org/x/sys v0.5.0 // indirect; tagx:ignore
)
\`, []Require{
			{"golang.org/x/tools", "v0.6.0", false},
			{"golang.org/x/mod", "v0.8.0", true},
			{"golang.org/x/sys", "v0.5.0", true},
		}},
		{"other blocks are ignored", \`module example.com/app

go 1.27

toolchain go1.27.5

require (
	github.com/google/uuid v1.6.0
	golang.org/x/sync v0.10.0
)

require golang.org/x/net v0.33.0 // indirect

replace (
	golang.org/x/sync v0.10.0 => ../sync
)

tool golang.org/x/tools/cmd/stringer
\`, []Require{
			{"github.com/google/uuid", "v1.6.0", false},
			{"golang.org/x/sync", "v0.10.0", false},
			{"golang.org/x/net", "v0.33.0", true},
		}},
	}
	for _, c := range cases {
		got := ParseRequires(c.gomod)
		if !slices.Equal(got, c.want) {
			t.Errorf("%s:\\n got  %v\\n want %v", c.name, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestParseRequires` passes for all four go.mod files.',
    },
  ],
  summary: [
    'go.mod names the module and pins each dependency to an exact version; // indirect marks modules you don\'t import directly.',
    'go get adds, upgrades, downgrades (@version) or removes (@none) requirements; go mod tidy syncs go.mod and go.sum with your imports.',
    'go.sum records content hashes; every download is verified, and the checksum database guards first downloads.',
    'Commit go.mod and go.sum; never edit the module cache.',
    'Inspect dependencies with go list -m (-u) all, go mod why -m and go mod graph.',
  ],
  furtherReading: [
    { title: 'Go Modules Reference: go get', url: 'https://go.dev/ref/mod#go-get', kind: 'official' },
    { title: 'Go Modules Reference: go mod tidy', url: 'https://go.dev/ref/mod#go-mod-tidy', kind: 'official' },
    { title: 'Go Modules Reference: go.sum files', url: 'https://go.dev/ref/mod#go-sum-files', kind: 'official' },
    { title: 'Go Modules Reference: Checksum database', url: 'https://go.dev/ref/mod#checksum-database', kind: 'official' },
    { title: 'Go blog: Using Go Modules', url: 'https://go.dev/blog/using-go-modules', kind: 'blog' },
  ],
  thinking: {
    model:
      '`go.mod` states what you require and `go.sum` proves what you got. Every dependency change is a code change you are importing from someone else, so treat `go get` like merging their pull request: deliberately, reviewed, and tested.',
    questions: [
      'Why is this module in my graph? (`go mod why -m`)',
      'Is it a direct dependency, or indirect through something else?',
      'What changed between the version I have and the one I am moving to?',
      'Are `go.mod` and `go.sum` committed and in sync with my imports?',
      'Is this new dependency worth its maintenance and supply-chain risk, or could the standard library do it?',
    ],
    approach: [
      'Add or change one dependency at a time with `go get module@version`.',
      'Run `go mod tidy` so `go.mod` and `go.sum` match your imports.',
      'Review the diff of `go.mod`, `go.sum` and, for upgrades, the upstream changelog.',
      'Build and run the full test suite, then commit the code and the module files together.',
      'Periodically check for available updates (`go list -m -u all`) and known vulnerabilities (`govulncheck`).',
    ],
    rulesOfThumb: [
      'Never hand-edit `go.sum`; never edit files in the module cache.',
      'Avoid blanket `go get -u ./...` in one commit; upgrade in small, reviewable steps.',
      'A small helper from a large dependency tree is often cheaper to write yourself.',
      'A `go.sum` mismatch is a security signal: stop and investigate, do not delete the line.',
    ],
    misconceptions: [
      {
        myth: '`go.sum` is a lock file that decides which versions are used.',
        reality: '`go.mod` and minimal version selection decide versions. `go.sum` only records checksums to verify the downloads.',
      },
      {
        myth: '`// indirect` dependencies can be ignored.',
        reality: 'They are part of your build and your supply chain. They are marked indirect only because you do not import them yourself.',
      },
    ],
    models: ['data-outlives-code', 'blast-radius', 'think-like-an-attacker'],
  },
}
