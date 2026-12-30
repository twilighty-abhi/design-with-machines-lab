import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-dependency-hygiene',
  moduleId: 'l7-m22-vulnerability-management',
  title: 'Dependency hygiene',
  minutes: 12,
  objectives: [
    'Decide whether a dependency is worth adding, and see what it pulls in',
    'Find outdated, retracted and deprecated modules with go list -m -u',
    'Update safely with go get, go mod tidy and the tests, and understand why MVS never upgrades silently',
    'Keep the Go toolchain current with the go and toolchain lines',
    'Automate the routine with Dependabot (or Renovate) plus govulncheck',
  ],
  skills: ['production', 'security'],
  intro: md(
    "Every dependency is code you ship but didn't write: it can have bugs and vulnerabilities, it can be abandoned, and its own dependencies come along too. Go's culture leans toward **fewer dependencies** (the standard library covers HTTP, JSON, SQL interfaces, crypto, templates and testing), and Go's module system makes the ones you do take reproducible and verifiable.",
    "Hygiene is a routine, not a one-off: choose dependencies deliberately, update them in small regular steps rather than one huge painful jump a year later, keep the toolchain current, and let automation open the pull requests.",
  ),
  analogy: md(
    "Dependencies are like the food in a shared fridge. Every item you bring in is something someone must check the date on. Buy only what you'll use, label it (go.mod and go.sum), check the dates every week (go list -m -u, Dependabot), and throw out anything recalled (govulncheck) or that nobody touches any more (go mod tidy).",
  ),
  internals: md(
    "### How Go picks versions: Minimal Version Selection",
    "Each module's `go.mod` states the **minimum** version it needs of each dependency. The go command selects, for every module, the highest of those minimums, and nothing newer. So builds are reproducible without a separate lock file, and **versions only change when someone edits a go.mod**, typically you running `go get`. A new release of a dependency never sneaks into your build; the flip side is that fixes don't arrive unless you upgrade.",
    "`go.sum` records cryptographic hashes of each module version; the go command checks downloads against it and, for new modules, against the public checksum database (`sum.golang.org`), so a compromised proxy or a re-tagged release can't change code you already depend on. `go mod verify` re-checks the local module cache.",
    "### Seeing what you have",
    "- `go list -m all`: every module in the build list. `-u` adds available updates (`[v0.45.0]`), and marks retracted versions and deprecated modules (`-json` exposes `Retracted` and `Deprecated` fields).\n- `go mod why -m <module>` / `go mod why <package>`: the import chain that requires it.\n- `go mod graph`: the requirement graph, one edge per line.\n- `go version -m <binary>`: the modules compiled into a binary.",
    "### Updating",
    "- `go get example.com/mod@v1.6.0` (or `@latest`, `@patch`): one module, plus whatever its new go.mod requires.\n- `go get -u=patch ./...`: patch releases for everything your packages import: low risk, good for a weekly routine.\n- `go get -u ./...`: latest minor/patch for all of them: do it with tests, in its own PR.\n- `go mod tidy`: add missing and remove unused requirements, keep go.sum complete.",
    "Major versions are different modules: `v2+` lives at a path ending in `/v2`, so `go list -m -u` won't offer `v1 → v2`, and upgrading means changing import paths. Below v1, semver promises nothing: `v0.3 → v0.4` may break you.",
    "### The toolchain is a dependency too",
    "The `go` line in go.mod is the minimum Go version for the module; an optional `toolchain` line names the preferred toolchain. Standard-library security fixes ship in point releases (1.27.4 → 1.27.5), so upgrading Go is part of dependency hygiene: `go get go@1.27.5` raises the `go` line, `go get toolchain@go1.27.5` the toolchain line. Also update the CI Go version and the `golang:` image tag.",
  ),
  deepDive: md(
    "### Recorded: the govulncheck tutorial module",
    "Captured for this lesson with Go 1.27.5 against the public proxy:",
    fence(`$ go list -m -u all
vuln.tutorial
golang.org/x/text v0.3.5 [v0.45.0]
golang.org/x/tools v0.0.0-20180917221912-90fa682c2a6e [v0.54.0]

$ go mod why golang.org/x/text/language
# golang.org/x/text/language
vuln.tutorial
golang.org/x/text/language

$ go mod graph
vuln.tutorial go@1.27.5
vuln.tutorial golang.org/x/text@v0.3.5
go@1.27.5 toolchain@go1.27.5
golang.org/x/text@v0.3.5 golang.org/x/tools@v0.0.0-20180917221912-90fa682c2a6e`, 'text'),
    "`x/tools` is only there because old `x/text` required it; upgrading `x/text` and running `go mod tidy` can drop it.",
    "### Before adding a dependency",
    "- Could the standard library, or 50 lines of your own code, do it? (\"A little copying is better than a little dependency.\")\n- Is it maintained: recent releases, responsive issues, more than one maintainer?\n- What does it pull in? Add it in a branch and look at the `go.mod` diff and `go mod graph`.\n- License compatible? Any known vulnerabilities (`govulncheck`)?\n- Is the API stable (v1+), and is it used widely enough that problems get found?",
    "### Automating updates with Dependabot",
    fence(`# .github/dependabot.yml
version: 2
updates:
  - package-ecosystem: gomod
    directory: /
    schedule:
      interval: weekly
    groups:
      go-minor-and-patch:
        update-types: [minor, patch]
  - package-ecosystem: docker
    directory: /
    schedule:
      interval: weekly
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly`, 'yaml'),
    "Grouping minor and patch updates into one weekly PR keeps the noise down; majors arrive separately because they need code changes. CI (tests, `-race`, govulncheck) is what makes merging those PRs safe. Renovate is a popular alternative with similar features.",
    "### Retracting your own bad release",
    "If you publish a broken version of a library, add a `retract` directive to its go.mod in a new release: `retract v1.4.1 // corrupts data on Windows`. Users then see it marked `(retracted)` by `go list -m -u`, and `go get @latest` skips it.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"
)

// Recorded: go list -m -u -json all (Go 1.27.5), with the Dir, GoMod, Sum
// and GoModSum fields removed for brevity.
const listing = \`{
	"Path": "vuln.tutorial",
	"Main": true,
	"GoVersion": "1.27.5"
}
{
	"Path": "golang.org/x/text",
	"Version": "v0.3.5",
	"Time": "2020-12-08T00:13:44Z",
	"Update": {
		"Path": "golang.org/x/text",
		"Version": "v0.45.0",
		"Time": "2026-12-09T16:00:18Z"
	},
	"GoVersion": "1.11"
}
{
	"Path": "golang.org/x/tools",
	"Version": "v0.0.0-20180917221912-90fa682c2a6e",
	"Time": "2018-09-17T22:19:12Z",
	"Update": {
		"Path": "golang.org/x/tools",
		"Version": "v0.54.0",
		"Time": "2026-12-09T23:22:27Z"
	},
	"Indirect": true
}
\`

// Module mirrors the fields of \`go help list\` -m output that we use.
type Module struct {
	Path       string
	Version    string
	Time       *time.Time
	Update     *Module
	Main       bool
	Indirect   bool
	Deprecated string
}

func main() {
	dec := json.NewDecoder(strings.NewReader(listing))
	for {
		var m Module
		if err := dec.Decode(&m); err == io.EOF {
			break
		} else if err != nil {
			fmt.Println(err)
			return
		}
		if m.Main || m.Update == nil {
			continue
		}
		kind := "direct"
		if m.Indirect {
			kind = "indirect"
		}
		behind := m.Update.Time.Sub(*m.Time).Hours() / 24 / 365
		note := ""
		if strings.Count(m.Version, "-") >= 2 {
			note = " (pseudo-version: an untagged commit)"
		}
		fmt.Printf("%-8s %s %s -> %s, %.1f years behind%s\\n",
			kind, m.Path, m.Version, m.Update.Version, behind, note)
	}
}`,
    expectedOutput: `direct   golang.org/x/text v0.3.5 -> v0.45.0, 6.0 years behind
indirect golang.org/x/tools v0.0.0-20180917221912-90fa682c2a6e -> v0.54.0, 8.2 years behind (pseudo-version: an untagged commit)`,
  },
  walkthrough: [
    { lines: [11, 40], text: "Recorded `go list -m -u -json all` output: a stream of JSON objects, one per module. The main module has `Main: true`; outdated modules carry an `Update` object with the newer version and its release time." },
    { lines: [42, 51], text: "A struct with the subset of fields documented in `go help list` for `-m`. `Deprecated` would hold the module author's deprecation message; `Retracted` (not used here) lists reasons a version was retracted." },
    { lines: [53, 65], text: "`json.Decoder` reads the stream until `io.EOF`. Modules without an update (and the main module) are skipped." },
    { lines: [66, 74], text: "`Indirect` means no package in your module imports it directly; it's required by another dependency. A version with a timestamp and commit hash after the base is a pseudo-version: an untagged commit, often a sign of an old or unusual requirement." },
    { lines: [75, 76], text: "\"Years behind\" uses the release times of the current and latest versions. Six years of `x/text` releases is exactly how the vulnerabilities from the previous lesson piled up." },
  ],
  mistakes: [
    {
      title: 'Updating everything once a year',
      explanation: "A big-bang `go get -u ./...` after a year changes dozens of modules at once; when tests fail, you can't tell which update broke them, so the upgrade stalls and the vulnerabilities stay. Small weekly updates (patch and minor, grouped) are each easy to review and revert.",
    },
    {
      title: 'Hand-editing go.mod and skipping tidy',
      wrong: `# edit go.mod: golang.org/x/text v0.3.5 -> v0.45.0
git commit -am "bump x/text"`,
      right: `go get golang.org/x/text@v0.45.0
go mod tidy
go test ./...`,
      explanation: "A hand edit leaves `go.sum` without the new hashes and keeps stale indirect requirements; the next build or CI's `go mod tidy -diff` fails. `go get` updates go.mod and go.sum consistently, and `tidy` prunes what's no longer needed.",
    },
    {
      title: 'Expecting go list -m -u to offer v2',
      explanation: "`example.com/lib` and `example.com/lib/v2` are different module paths. `-u` only shows newer versions of the same path, so you can sit on v1 forever without noticing. Check the project's releases occasionally, and treat a major upgrade as a code change (import paths, API).",
    },
    {
      title: 'Forgetting the toolchain and base images',
      explanation: "Modules are current, but the service is built with an old Go point release (stdlib vulnerabilities) on a months-old base image (stale CA certificates). Include the `go`/`toolchain` lines, the CI Go version and Dockerfile `FROM` lines in the same routine. The Dependabot config above covers the `FROM` lines (the `docker` ecosystem) and action versions; check whether your bot also bumps the `go`/`toolchain` lines and the `go-version` your CI installs, and bump them by hand if not.",
    },
  ],
  bestPractices: [
    "Prefer the standard library; add a dependency only after checking maintenance, transitive weight and license.",
    "Run `go list -m -u all` and govulncheck regularly; let Dependabot or Renovate open small grouped PRs.",
    "Update with `go get`, then `go mod tidy`, then the full test suite (with `-race`).",
    "Keep `go`/`toolchain` lines, CI Go version and base images current; stdlib fixes ship in point releases.",
    "Treat v0 minor bumps and major versions as potentially breaking, and review them as code changes.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A dependency of yours publishes v1.8.1 with a security fix. Your go.mod requires v1.8.0. When does your build start using v1.8.1?',
      options: [
        'Immediately, on the next build',
        'When go.sum is refreshed by the proxy',
        'Only when a go.mod in your build list is changed to require it, for example by go get',
        'After go mod verify',
      ],
      answer: 2,
      explanation: "Minimal Version Selection uses the minimums written in go.mod files. Nothing changes until someone raises a requirement, which is why regular updates matter.",
    },
    {
      kind: 'mcq',
      prompt: 'Which command applies only patch-level updates to the modules your packages import?',
      options: ['go get -u ./...', 'go get -u=patch ./...', 'go mod tidy', 'go list -m -u all'],
      answer: 1,
      explanation: "`-u=patch` restricts upgrades to newer patch releases of the current minor versions. `go list -m -u` only reports.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	for _, v := range []string{"v1.4.2", "v0.0.0-20180917221912-90fa682c2a6e", "v2.1.0+incompatible"} {
		core, _, _ := strings.Cut(strings.TrimPrefix(v, "v"), "-")
		core, _, _ = strings.Cut(core, "+")
		fmt.Println(core)
	}
}`,
      answer: `1.4.2
0.0.0
2.1.0`,
      explanation: "The pseudo-version's suffix starts at the first `-`, and `+incompatible` is build metadata after `+`. What remains is MAJOR.MINOR.PATCH.",
    },
    {
      kind: 'mcq',
      prompt: '`golang.org/x/tools` appears in your go.mod as `// indirect`. What does that mean?',
      options: [
        'It is only used in tests',
        'No package in your module imports it directly; it is required by another module in the build',
        'It has been retracted',
        'It is vendored',
      ],
      answer: 1,
      explanation: "Indirect requirements are recorded so the build list is complete. `go mod why -m golang.org/x/tools` shows who needs it, and upgrading that module may let `go mod tidy` remove it.",
    },
  ],
  exercises: [
    {
      id: 'l7-dependency-hygiene-ex1',
      title: 'Classify an update',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A weekly update bot needs to know how risky each update is. Using the provided `core` parser (it handles pre-releases, pseudo-versions and `+incompatible`), implement `classify(cur, next)`:",
        "- `kind` is `\"major\"`, `\"minor\"`, `\"patch\"` or `\"none\"`, the first of MAJOR, MINOR, PATCH that differs.\n- `risky` is true for any major change, and for a minor change when the current major version is 0 (semver makes no promises below v1).\n- Return the error from `core` if either version is malformed.",
      ),
      starter: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// core parses the MAJOR.MINOR.PATCH part of a module version such as
// v1.4.2, v1.5.0-rc.1, v0.0.0-20180917221912-90fa682c2a6e or v2.0.0+incompatible.
func core(v string) ([3]int, error) {
	var n [3]int
	s, ok := strings.CutPrefix(v, "v")
	if !ok {
		return n, fmt.Errorf("version %q must start with v", v)
	}
	s, _, _ = strings.Cut(s, "+")
	s, _, _ = strings.Cut(s, "-")
	parts := strings.Split(s, ".")
	if len(parts) != 3 {
		return n, fmt.Errorf("version %q is not vMAJOR.MINOR.PATCH", v)
	}
	for i, p := range parts {
		x, err := strconv.Atoi(p)
		if err != nil || x < 0 {
			return n, fmt.Errorf("version %q: bad number %q", v, p)
		}
		n[i] = x
	}
	return n, nil
}

// classify says what kind of update cur -> next is, and whether semver
// allows it to break you: any major change, or any minor change below v1.
func classify(cur, next string) (kind string, risky bool, err error) {
	// TODO: parse both with core, then compare major, minor, patch.
	return "patch", false, nil
}

func main() {
	fmt.Println(classify("v1.4.2", "v1.4.3"))
	fmt.Println(classify("v1.4.2", "v1.6.0"))
	fmt.Println(classify("v0.3.5", "v0.45.0"))
	fmt.Println(classify("v0.0.0-20180917221912-90fa682c2a6e", "v0.54.0"))
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// core parses the MAJOR.MINOR.PATCH part of a module version such as
// v1.4.2, v1.5.0-rc.1, v0.0.0-20180917221912-90fa682c2a6e or v2.0.0+incompatible.
func core(v string) ([3]int, error) {
	var n [3]int
	s, ok := strings.CutPrefix(v, "v")
	if !ok {
		return n, fmt.Errorf("version %q must start with v", v)
	}
	s, _, _ = strings.Cut(s, "+")
	s, _, _ = strings.Cut(s, "-")
	parts := strings.Split(s, ".")
	if len(parts) != 3 {
		return n, fmt.Errorf("version %q is not vMAJOR.MINOR.PATCH", v)
	}
	for i, p := range parts {
		x, err := strconv.Atoi(p)
		if err != nil || x < 0 {
			return n, fmt.Errorf("version %q: bad number %q", v, p)
		}
		n[i] = x
	}
	return n, nil
}

// classify says what kind of update cur -> next is, and whether semver
// allows it to break you: any major change, or any minor change below v1.
func classify(cur, next string) (kind string, risky bool, err error) {
	a, err := core(cur)
	if err != nil {
		return "", false, err
	}
	b, err := core(next)
	if err != nil {
		return "", false, err
	}
	switch {
	case a[0] != b[0]:
		return "major", true, nil
	case a[1] != b[1]:
		return "minor", a[0] == 0, nil
	case a[2] != b[2]:
		return "patch", false, nil
	default:
		return "none", false, nil
	}
}

func main() {
	fmt.Println(classify("v1.4.2", "v1.4.3"))
	fmt.Println(classify("v1.4.2", "v1.6.0"))
	fmt.Println(classify("v0.3.5", "v0.45.0"))
	fmt.Println(classify("v0.0.0-20180917221912-90fa682c2a6e", "v0.54.0"))
}`,
      hints: [
        "Call `core(cur)` and `core(next)` first and return any error.",
        "A tagless `switch` comparing `a[0] != b[0]`, then `a[1] != b[1]`, then `a[2] != b[2]` gives the kind in order.",
        "For the minor case, `risky` is simply `a[0] == 0`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestClassify(t *testing.T) {
	tests := []struct {
		cur, next string
		kind      string
		risky     bool
	}{
		{"v1.4.2", "v1.4.3", "patch", false},
		{"v1.4.2", "v1.6.0", "minor", false},
		{"v1.9.9", "v2.0.0", "major", true},
		{"v0.3.5", "v0.45.0", "minor", true},
		{"v0.3.5", "v0.3.9", "patch", false},
		{"v1.5.0-rc.1", "v1.5.0", "none", false},
		{"v0.0.0-20180917221912-90fa682c2a6e", "v0.54.0", "minor", true},
		{"v2.0.0+incompatible", "v2.1.0+incompatible", "minor", false},
		{"v1.10.0", "v1.9.0", "minor", false},
	}
	for _, tt := range tests {
		kind, risky, err := classify(tt.cur, tt.next)
		if err != nil || kind != tt.kind || risky != tt.risky {
			t.Errorf("classify(%q, %q) = %q, %v, %v; want %q, %v, nil",
				tt.cur, tt.next, kind, risky, err, tt.kind, tt.risky)
		}
	}
}

func TestClassifyErrors(t *testing.T) {
	for _, p := range [][2]string{{"1.2.3", "v1.2.4"}, {"v1.2", "v1.3.0"}, {"v1.2.3", "vx.y.z"}, {"v1.2.3", ""}} {
		if kind, _, err := classify(p[0], p[1]); err == nil {
			t.Errorf("classify(%q, %q) = %q, want an error", p[0], p[1], kind)
		}
	}
}` },
      expectedOutputDescription: '`TestClassify` and `TestClassifyErrors` pass.',
    },
  ],
  summary: [
    'Minimal Version Selection makes builds reproducible: versions change only when a go.mod changes.',
    'go list -m -u all, go mod why and go mod graph show what you depend on and why.',
    'Update in small steps with go get (-u=patch for routine updates), then go mod tidy and the tests.',
    'Major versions are new module paths; v0 minor bumps may break you.',
    'The Go toolchain and base images are dependencies too; automate updates with Dependabot or Renovate.',
  ],
  furtherReading: [
    { title: 'Managing dependencies', url: 'https://go.dev/doc/modules/managing-dependencies', kind: 'official' },
    { title: 'Go Modules Reference', url: 'https://go.dev/ref/mod', kind: 'spec' },
    { title: 'Go Toolchains', url: 'https://go.dev/doc/toolchain', kind: 'official' },
    { title: 'Russ Cox: Our Software Dependency Problem', url: 'https://research.swtch.com/deps', kind: 'blog' },
    { title: 'GitHub Docs: Dependabot options reference', url: 'https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference', kind: 'official' },
  ],
  glossary: ['mvs', 'go-mod', 'go-sum', 'go-mod-tidy', 'toolchain-directive', 'govulncheck', 'gosumdb'],
  thinking: {
    model:
      'Every dependency is a hire: code you did not write that now ships under your name, brings its own dependencies along, and needs looking after. Go\'s version selection never upgrades anything behind your back, so staying current is a routine you run on purpose, in small steps.',
    questions: [
      'Is this dependency worth its weight, or would twenty lines on top of the standard library do?',
      'What does it pull in transitively, and who maintains it?',
      'What is outdated, retracted or deprecated right now?',
      'Is this update a patch, a minor, or a new major version with a new import path?',
      'Are the Go toolchain and base images on the same update routine?',
    ],
    approach: [
      'Before adding a module, read its `go.mod`, activity, license and transitive graph (`go mod graph`).',
      'Weekly, or through a bot, list available updates with `go list -m -u all` and apply them in small batches.',
      'After `go get`, run `go mod tidy`, the tests and govulncheck.',
      'Read changelogs for minor bumps of v0 modules and for anything that touches security.',
      'Let Dependabot or Renovate open the pull requests, and keep merging them cheap.',
    ],
    rulesOfThumb: [
      'Small regular updates are cheap; a year of skipped updates is a project.',
      '`go get -u=patch` for routine updates; minor and major bumps one at a time.',
      'Prefer the standard library unless the dependency removes real complexity.',
      'Never hand-edit `go.mod` without running `go mod tidy` afterwards.',
    ],
    misconceptions: [
      {
        myth: '`go build` picks up the latest compatible versions, like some other package managers.',
        reality: 'Minimal Version Selection uses the minimum versions the `go.mod` files require; nothing changes until a `go.mod` changes.',
      },
      {
        myth: '`go list -m -u` shows every available upgrade.',
        reality: 'It does not offer new major versions, because v2 and later are different module paths; you have to look for those yourself.',
      },
    ],
    models: ['name-the-tradeoff', 'short-feedback-loops'],
  },
}
