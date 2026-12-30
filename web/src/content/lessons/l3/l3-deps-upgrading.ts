import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const mvsCode = `package main

import (
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
)

// reqs is a module requirement graph: each module@version lists
// the minimum versions it requires (what its go.mod says).
var reqs = map[string][]string{
	"app":      {"A@v1.2.0", "B@v1.1.0"},
	"A@v1.2.0": {"C@v1.3.0"},
	"B@v1.1.0": {"C@v1.4.0", "D@v1.0.0"},
	"C@v1.4.0": {"D@v1.2.0"},
}

// compare orders vMAJOR.MINOR.PATCH numerically: v1.10.0 > v1.9.0.
func compare(a, b string) int {
	pa := strings.Split(strings.TrimPrefix(a, "v"), ".")
	pb := strings.Split(strings.TrimPrefix(b, "v"), ".")
	for i := range 3 {
		x, _ := strconv.Atoi(pa[i])
		y, _ := strconv.Atoi(pb[i])
		if x != y {
			return x - y
		}
	}
	return 0
}

// mvs walks every reachable requirement and keeps, per module,
// the highest minimum version anyone asked for.
func mvs(root string) map[string]string {
	selected := map[string]string{}
	var visit func(node string)
	visit = func(node string) {
		for _, r := range reqs[node] {
			mod, ver, _ := strings.Cut(r, "@")
			if cur, ok := selected[mod]; !ok || compare(ver, cur) > 0 {
				selected[mod] = ver
			}
			visit(r)
		}
	}
	visit(root)
	return selected
}

func main() {
	build := mvs("app")
	for _, mod := range slices.Sorted(maps.Keys(build)) {
		fmt.Println(mod, build[mod])
	}
	fmt.Println(compare("v1.10.0", "v1.9.0") > 0)
}`

const pickStarter = `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// parse splits "v1.2.3" into its three numbers.
func parse(v string) [3]int {
	var out [3]int
	for i, p := range strings.SplitN(strings.TrimPrefix(v, "v"), ".", 3) {
		out[i], _ = strconv.Atoi(p)
	}
	return out
}

// pick returns the version go get would move to.
// mode "latest": the highest available version.
// mode "patch": the highest available version with the same major and minor as current.
// It never downgrades: if nothing qualifies is newer, it returns current.
func pick(current string, available []string, mode string) string {
	// TODO
	return ""
}

func main() {
	avail := []string{"v1.2.0", "v1.2.4", "v1.9.0", "v1.10.1", "v1.2.10"}
	fmt.Println(pick("v1.2.3", avail, "latest"))
	fmt.Println(pick("v1.2.3", avail, "patch"))
}`

const pickSolution = `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// parse splits "v1.2.3" into its three numbers.
func parse(v string) [3]int {
	var out [3]int
	for i, p := range strings.SplitN(strings.TrimPrefix(v, "v"), ".", 3) {
		out[i], _ = strconv.Atoi(p)
	}
	return out
}

// less reports whether version a is older than version b.
func less(a, b string) bool {
	pa, pb := parse(a), parse(b)
	for i := range 3 {
		if pa[i] != pb[i] {
			return pa[i] < pb[i]
		}
	}
	return false
}

// pick returns the version go get would move to.
// mode "latest": the highest available version.
// mode "patch": the highest available version with the same major and minor as current.
// It never downgrades: if nothing qualifies is newer, it returns current.
func pick(current string, available []string, mode string) string {
	best := current
	cur := parse(current)
	for _, v := range available {
		p := parse(v)
		if mode == "patch" && (p[0] != cur[0] || p[1] != cur[1]) {
			continue
		}
		if less(best, v) {
			best = v
		}
	}
	return best
}

func main() {
	avail := []string{"v1.2.0", "v1.2.4", "v1.9.0", "v1.10.1", "v1.2.10"}
	fmt.Println(pick("v1.2.3", avail, "latest"))
	fmt.Println(pick("v1.2.3", avail, "patch"))
}`

export const lesson: Lesson = {
  id: 'l3-deps-upgrading',
  moduleId: 'l3-m03-dependency-management',
  title: 'Upgrading, pinning and replacing',
  minutes: 14,
  glossary: ['mvs', 'go-mod', 'go-sum', 'gosumdb', 'goproxy', 'govulncheck', 'vendoring'],
  objectives: [
    'Explain minimal version selection: how go.mod minimums become the build list',
    'Upgrade, downgrade and remove dependencies with go get pkg@version, -u and -u=patch',
    'Inspect dependencies with go list -m all, go list -m -u all and go mod why',
    'Use replace (and exclude) deliberately, and know why a local replace must not be committed',
    'Describe what GOPROXY, go.sum and GOSUMDB protect, and check for known vulnerabilities with govulncheck',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "In Level 2 you created a module and added a dependency. Real projects live for years, so the harder problem is **change over time**: picking up a security fix, trying a fork, or finding out why some module is in your build at all.",
    "Go's answer is unusually simple. Each `require` line in `go.mod` is a **minimum** version, never a range. The `go` command builds with the highest of those minimums across the whole dependency graph, an algorithm called **minimal version selection** (MVS). Nothing upgrades unless a `go.mod` says so, so a build today and a build next year pick the same versions. You change versions explicitly with `go get`, and every change shows up as a diff in `go.mod` and `go.sum`.",
  ),
  analogy: md(
    "Think of a shared dinner where each guest writes down the *oldest* vintage of a wine they will accept. The host serves one bottle per wine: the newest vintage anyone wrote down, and never a newer one just because the shop has it. To get a newer vintage you have to change someone's note (`go get`). A `replace` is the host quietly swapping in a bottle from their own cellar: fine at home, but the guests can't take that bottle with them.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Minimal version selection over a requirement graph',
        code: mvsCode,
        steps: [
          { line: 53, note: '`main` asks for the build list of `app`. `app`\'s go.mod requires A v1.2.0 and B v1.1.0.', frames: [{ func: 'main', vars: [] }] },
          { line: 43, note: 'First requirement of `app`: A is not selected yet, so A = v1.2.0.', frames: [{ func: 'main', vars: [] }, { func: 'mvs("app")', vars: [{ name: 'selected', type: 'map[string]string', value: 'map[A:v1.2.0]', changed: true }] }, { func: 'visit("app")', vars: [{ name: 'r', type: 'string', value: '"A@v1.2.0"' }] }] },
          { line: 43, note: 'Visiting A@v1.2.0: its go.mod requires C v1.3.0. C = v1.3.0.', frames: [{ func: 'main', vars: [] }, { func: 'mvs("app")', vars: [{ name: 'selected', type: 'map[string]string', value: 'map[A:v1.2.0 C:v1.3.0]', changed: true }] }, { func: 'visit("app")', vars: [{ name: 'r', type: 'string', value: '"A@v1.2.0"' }] }, { func: 'visit("A@v1.2.0")', vars: [{ name: 'r', type: 'string', value: '"C@v1.3.0"' }] }] },
          { line: 43, note: 'Back in `app`, B is required at v1.1.0. B = v1.1.0.', frames: [{ func: 'main', vars: [] }, { func: 'mvs("app")', vars: [{ name: 'selected', type: 'map[string]string', value: 'map[A:v1.2.0 B:v1.1.0 C:v1.3.0]', changed: true }] }, { func: 'visit("app")', vars: [{ name: 'r', type: 'string', value: '"B@v1.1.0"' }] }] },
          { line: 42, note: 'B@v1.1.0 requires C v1.4.0. `compare("v1.4.0", "v1.3.0") > 0`, so the selection moves **up** to v1.4.0. MVS takes the maximum of the minimums.', frames: [{ func: 'main', vars: [] }, { func: 'mvs("app")', vars: [{ name: 'selected', type: 'map[string]string', value: 'map[A:v1.2.0 B:v1.1.0 C:v1.4.0]', changed: true }] }, { func: 'visit("app")', vars: [{ name: 'r', type: 'string', value: '"B@v1.1.0"' }] }, { func: 'visit("B@v1.1.0")', vars: [{ name: 'r', type: 'string', value: '"C@v1.4.0"' }, { name: 'cur', type: 'string', value: '"v1.3.0"' }] }] },
          { line: 43, note: 'C@v1.4.0 requires D v1.2.0. D = v1.2.0.', frames: [{ func: 'main', vars: [] }, { func: 'mvs("app")', vars: [{ name: 'selected', type: 'map[string]string', value: 'map[A:v1.2.0 B:v1.1.0 C:v1.4.0 D:v1.2.0]', changed: true }] }, { func: 'visit("app")', vars: [{ name: 'r', type: 'string', value: '"B@v1.1.0"' }] }, { func: 'visit("B@v1.1.0")', vars: [{ name: 'r', type: 'string', value: '"C@v1.4.0"' }] }, { func: 'visit("C@v1.4.0")', vars: [{ name: 'r', type: 'string', value: '"D@v1.2.0"' }] }] },
          { line: 42, note: 'B also requires D v1.0.0, but v1.0.0 is older than the selected v1.2.0, so nothing changes. MVS never downgrades.', frames: [{ func: 'main', vars: [] }, { func: 'mvs("app")', vars: [{ name: 'selected', type: 'map[string]string', value: 'map[A:v1.2.0 B:v1.1.0 C:v1.4.0 D:v1.2.0]' }] }, { func: 'visit("app")', vars: [{ name: 'r', type: 'string', value: '"B@v1.1.0"' }] }, { func: 'visit("B@v1.1.0")', vars: [{ name: 'r', type: 'string', value: '"D@v1.0.0"' }, { name: 'cur', type: 'string', value: '"v1.2.0"' }] }] },
          { line: 57, note: 'The build list is printed in module order. No version newer than some go.mod asked for was chosen, even if C v1.9.0 existed.', frames: [{ func: 'main', vars: [{ name: 'build', type: 'map[string]string', value: 'map[A:v1.2.0 B:v1.1.0 C:v1.4.0 D:v1.2.0]' }] }], output: 'A v1.2.0\nB v1.1.0\nC v1.4.0\nD v1.2.0\ntrue' },
        ],
      },
    },
    caption: md(
      "A toy version of MVS: walk every reachable `require` and keep, per module, the **highest minimum**. The real algorithm in the `go` command also handles graph pruning (Go 1.17+), `exclude`, `replace` and major-version suffixes, but the core rule is exactly this.",
    ),
  },
  internals: md(
    "### What the module reference guarantees",
    "- A `require` line states a **minimum** version. The build list is computed by **minimal version selection**: for each module path, the maximum version required anywhere in the (pruned) graph. The result is reproducible without a lock file, because `go.mod` already pins every input.\n- `go.sum` holds cryptographic hashes of each module's zip and `go.mod`. A download whose hash differs is an error.\n- Versions are semantic versions compared numerically: `v1.10.0` is newer than `v1.9.0`. A new major version from v2 on is a **different module path** ending in `/v2`, so v1 and v2 can coexist in one build.\n- `replace` and `exclude` only take effect in the **main module's** `go.mod`. They are ignored when your module is someone else's dependency.",
    "### Moving versions with go get",
    fence(`go get example.com/pkg@v1.4.2    # exactly this version (up or down)
go get example.com/pkg@latest    # highest release version
go get -u=patch example.com/pkg  # newest patch of the current minor, for pkg and its deps
go get -u ./...                  # newer minor/patch for everything the packages import
go get example.com/pkg@none      # remove the requirement (and downgrade what needs it)
go mod tidy                      # add missing, drop unused, fix // indirect markers`, 'sh'),
    "Since Go 1.18, `go get` only edits `go.mod`; it no longer builds or installs. To install a command, use `go install example.com/cmd@version`.",
    "### Inspecting the graph (recorded output)",
    "Recorded with the local Go 1.27.5 toolchain on a module that required `golang.org/x/text v0.14.0`. `-u` adds the newest available version in brackets:",
    fence(`$ go list -m -u all
example.com/hello
golang.org/x/mod v0.8.0 [v0.44.0]
golang.org/x/sys v0.5.0 [v0.51.0]
golang.org/x/text v0.14.0 [v0.45.0]
golang.org/x/tools v0.6.0 [v0.54.0]

$ go get golang.org/x/text@latest
go: upgraded golang.org/x/text v0.14.0 => v0.45.0

$ go mod why golang.org/x/text/language
# golang.org/x/text/language
example.com/hello
golang.org/x/text/language`, 'text'),
    "The extra `x/mod`, `x/sys`, `x/tools` lines come from `x/text`'s own `go.mod`; they appear in the module graph even though no package of theirs is built.",
    "### Where modules come from (gc toolchain defaults)",
    "`GOPROXY` defaults to `https://proxy.golang.org,direct`: the `go` command asks Google's module mirror first and falls back to the origin repository. `GOSUMDB` defaults to `sum.golang.org`, a transparency log; the first time a module version enters your `go.sum`, its hash is checked against that log, so a compromised server can't hand you different code than everybody else got. For private code set `GOPRIVATE=git.corp.example/*`, which skips both the proxy and the checksum database for matching paths.",
    "A `go.sum` entry looks like this (real lines from the module above):",
    fence(`golang.org/x/text v0.14.0 h1:ScX5w1eTa3QqT8oi6+ziP7dTV1S2+ALU0bI+0zXKWiQ=
golang.org/x/text v0.14.0/go.mod h1:18ZOQIKpY8NJVqYksKHtTdi31H5itFRjB5/qKTNYzSU=`, 'text'),
  ),
  deepDive: md(
    "### replace and exclude",
    fence(`module example.com/app

go 1.27.5

require example.com/greet v1.3.0

// Use my patched fork while upstream reviews the fix.
replace example.com/greet => ../greetfork

// v1.1.0 has a known bug; never select it.
exclude example.com/greet v1.1.0`, 'text'),
    "A path on the right (`../greetfork`) must contain a `go.mod`; a module path with a version (`=> github.com/me/greet v1.3.1-fix`) is fetched like any module. A replace without a version on the left applies to **every** version. Recorded output after the replace above:",
    fence(`$ go list -m all
example.com/app
example.com/greet v1.3.0 => ../greetfork`, 'text'),
    "Use `go mod edit -replace=old=new` and `-dropreplace=old` to change these lines from scripts.",
    "### Vulnerability checks",
    "`govulncheck` (module `golang.org/x/vuln`) reads the Go vulnerability database and, unlike most scanners, reports only vulnerabilities your code can actually **reach**. Recorded on a module pinned to an old `x/text` that calls `language.Parse`:",
    fence(`$ go run golang.org/x/vuln/cmd/govulncheck@latest ./...
=== Symbol Results ===

Vulnerability #1: GO-2021-0113
    Out-of-bounds read in golang.org/x/text/language
  More info: https://pkg.go.dev/vuln/GO-2021-0113
  Module: golang.org/x/text
    Found in: golang.org/x/text@v0.3.5
    Fixed in: golang.org/x/text@v0.3.7
    Example traces found:
      #1: main.go:10:28: hello.main calls language.Parse

Your code is affected by 1 vulnerability from 1 module.`, 'text'),
    "The fix is the normal upgrade: `go get golang.org/x/text@v0.3.7` (or later), `go mod tidy`, run the tests, commit.",
    "### Vendoring",
    "`go mod vendor` copies every needed package into `vendor/` plus a `vendor/modules.txt` manifest. When `vendor/` exists and the `go` version in `go.mod` is 1.14 or later, builds use it automatically (`-mod=vendor`). Vendor when builds must work with no network or proxy at all; otherwise the module cache plus `go.sum` already gives reproducible builds.",
  ),
  example: {
    runnable: true,
    code: mvsCode,
    expectedOutput: `A v1.2.0
B v1.1.0
C v1.4.0
D v1.2.0
true`,
  },
  walkthrough: [
    { lines: [11, 18], text: "Each map entry is one `go.mod`: the module at a version and the **minimum** versions it requires. `C@v1.3.0` and `D@*` have no requirements, so they have no entry and `reqs[node]` returns a nil slice." },
    { lines: [20, 32], text: "Semantic versions compare **numerically**, component by component. A plain string comparison would say `\"v1.10.0\" < \"v1.9.0\"`." },
    { lines: [36, 50], text: "The walk: for every requirement edge, raise the selected version if this edge asks for more, then recurse into that module@version's own requirements." },
    { lines: [52, 56], text: "Result: C is v1.4.0, not v1.3.0 (B needs at least v1.4.0) and not any newer release that might exist. D is v1.2.0 because C v1.4.0 asked for it, overriding B's v1.0.0." },
    { lines: [57, 57], text: "`compare` treats v1.10.0 as newer than v1.9.0, printing `true`." },
  ],
  mistakes: [
    {
      title: 'Using go get to install a command',
      wrong: `$ cd ~ && go get example.com/cmd/tool`,
      right: `$ go install example.com/cmd/tool@latest`,
      explanation: md(
        "Since Go 1.18 `go get` only manages `go.mod`. Outside a module it refuses (recorded):",
        fence(`go: go.mod file not found in current directory or any parent directory.
	'go get' is no longer supported outside a module.
	To build and install a command, use 'go install' with a version,
	like 'go install example.com/cmd@latest'`, 'text'),
      ),
    },
    {
      title: 'Committing a replace that points at your laptop',
      wrong: `replace example.com/greet => ../greetfork`,
      right: `// Push the fork and depend on it by module path and version:
replace example.com/greet => github.com/me/greet v1.3.1-0.20261201120000-abcdef123456
// ...or, better, keep local forks in an uncommitted go.work (next lesson).`,
      explanation: md(
        "A directory replace only works on machines where that directory exists. CI and teammates get (recorded):",
        fence(`main.go:6:2: example.com/greet@v1.3.0: replacement directory ../missingfork does not exist`, 'text'),
        "Also remember replaces are ignored for anyone who imports your module, so they can never be a fix for your users.",
      ),
    },
    {
      title: 'Comparing versions as strings',
      wrong: `if latest > current { // "v1.10.0" > "v1.9.0" is false!
	upgrade()
}`,
      right: `// Parse major/minor/patch as integers, or in tooling
// use golang.org/x/mod/semver.Compare(current, latest) < 0.`,
      explanation: "String comparison is byte-wise, so `\"v1.10.0\" < \"v1.9.0\"`. The `go` command compares semantic versions numerically, and so must any script that reasons about versions.",
    },
    {
      title: 'Blanket upgrades with no review',
      wrong: `$ go get -u ./... && git commit -am "bump deps"`,
      right: `$ go list -m -u all          # see what is available
$ go get -u=patch ./...      # take patch releases first
$ go test ./... && govulncheck ./...
$ git diff go.mod go.sum     # review, then commit`,
      explanation: "`-u` moves every transitive dependency to its newest minor version at once. That is sometimes right, but do it deliberately: read the diff, run the tests, and prefer smaller steps (`-u=patch`, or one module at a time) when something breaks.",
    },
  ],
  bestPractices: [
    "Change versions with `go get mod@version`, then run `go mod tidy`; commit `go.mod` and `go.sum` together.",
    "Check `go list -m -u all` and `govulncheck ./...` regularly (CI is a good place), and upgrade in small, tested steps.",
    "Use `replace` for short-lived forks only, with a comment explaining why and when it can go; never commit directory replaces.",
    "Set `GOPRIVATE` for private module paths instead of disabling the checksum database globally.",
    "Use `go mod why` and `go mod graph` before adding a dependency to see what you are really pulling in.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Your module requires A and B. A\'s go.mod requires C v1.3.0, B\'s requires C v1.5.0, and C v1.9.0 is the newest release. Which C does `go build` use?',
      options: ['v1.3.0', 'v1.5.0', 'v1.9.0', 'It fails: conflicting requirements'],
      answer: 1,
      explanation: "MVS picks the highest of the **minimums** (v1.5.0). It never picks a newer release just because one exists; that only happens when a `go.mod` (usually yours, via `go get`) asks for it.",
    },
    {
      kind: 'predict',
      prompt: 'Strings vs numbers. What does this print?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	a, b := "v1.10.0", "v1.9.0"
	fmt.Println(a > b)
	fmt.Println(strings.Compare(a, b))
}`,
      answer: `false
-1`,
      explanation: "Strings compare byte by byte: at index 3, `'1'` < `'9'`, so `\"v1.10.0\"` sorts **before** `\"v1.9.0\"`. Semantic versions need numeric comparison.",
    },
    {
      kind: 'findbug',
      prompt: 'This go.mod builds on the author\'s machine but fails in CI. Click the line responsible.',
      code: `module example.com/shop

go 1.27.5

require (
	example.com/payments v1.4.0
	golang.org/x/text v0.21.0
)

replace example.com/payments => ../../payments-wip`,
      bugLines: [10],
      explanation: "A directory replace depends on a path that only exists locally. Use a `go.work` file (not committed) for local development across modules, or publish the fork and replace with a module path and version.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `go.sum` contribute that `go.mod` does not?',
      options: [
        'The list of versions to build with',
        'Hashes of each module\'s content, so a different download for the same version is rejected',
        'The latest available version of each dependency',
        'A copy of the dependencies\' source code',
      ],
      answer: 1,
      explanation: "`go.mod` (via MVS) decides **which** versions; `go.sum` makes sure those versions have the exact **content** you had before. New entries are checked against the checksum database (`GOSUMDB`).",
    },
    {
      kind: 'mcq',
      prompt: 'You are on example.com/lib v1.4.2. Releases v1.4.5 and v1.6.0 exist. What does `go get -u=patch example.com/lib` select?',
      options: ['v1.4.2 (unchanged)', 'v1.4.5', 'v1.6.0', 'v2.0.0 if it exists'],
      answer: 1,
      explanation: "`-u=patch` stays on the current minor (v1.4.x) and takes its newest patch. `-u` or `@latest` would choose v1.6.0. v2 is a different module path (`example.com/lib/v2`) and is never chosen by an upgrade.",
    },
  ],
  exercises: [
    {
      id: 'l3-deps-upgrading-ex1',
      title: 'What would go get pick?',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `pick(current, available, mode)`, a tiny model of upgrade selection:",
        "- mode `\"latest\"`: the highest version in `available` (like `go get mod@latest`).\n- mode `\"patch\"`: the highest version with the **same major and minor** as `current` (like `go get -u=patch`).\n- Never downgrade: if nothing qualifying is newer than `current`, return `current`.",
        "Versions are `vMAJOR.MINOR.PATCH` and must be compared numerically (`v1.2.10` is newer than `v1.2.4`). `parse` is provided. For the sample in `main`, the output is `v1.10.1` then `v1.2.10`.",
      ),
      starter: pickStarter,
      solution: pickSolution,
      hints: [
        "Start with `best := current` and loop over `available`, replacing `best` whenever a qualifying version is newer.",
        "Write `less(a, b string) bool` that compares the three numbers from `parse` in order and returns at the first difference.",
        "For patch mode, skip versions whose `parse(v)[0]` or `parse(v)[1]` differ from the current version's.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestPick(t *testing.T) {
	avail := []string{"v1.2.0", "v1.2.4", "v1.9.0", "v1.10.1", "v1.2.10"}
	tests := []struct {
		current, mode, want string
		avail             []string
	}{
		{"v1.2.3", "latest", "v1.10.1", avail},
		{"v1.2.3", "patch", "v1.2.10", avail},
		{"v1.9.0", "patch", "v1.9.0", avail},
		{"v1.11.0", "latest", "v1.11.0", avail},
		{"v0.3.0", "latest", "v0.3.0", nil},
		{"v1.2.11", "patch", "v1.2.11", avail},
		{"v2.0.0", "patch", "v2.0.0", []string{"v1.9.9", "v2.0.0"}},
	}
	for _, tt := range tests {
		if got := pick(tt.current, tt.avail, tt.mode); got != tt.want {
			t.Errorf("pick(%q, %v, %q) = %q, want %q", tt.current, tt.avail, tt.mode, got, tt.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestPick` passes.',
    },
  ],
  summary: [
    'require lines are minimums; minimal version selection builds with the highest minimum per module, so builds are reproducible without a lock file.',
    'Change versions explicitly with go get mod@version, @latest, -u=patch or @none, then go mod tidy; go install builds commands.',
    'go list -m all, go list -m -u all, go mod why and go mod graph show what you depend on and why.',
    'replace and exclude apply only in the main module; directory replaces must not be committed.',
    'GOPROXY serves modules, go.sum plus GOSUMDB verify their content, and govulncheck reports reachable known vulnerabilities.',
  ],
  furtherReading: [
    { title: 'Go Modules Reference: Minimal version selection', url: 'https://go.dev/ref/mod#minimal-version-selection', kind: 'spec' },
    { title: 'Go Modules Reference: go get', url: 'https://go.dev/ref/mod#go-get', kind: 'spec' },
    { title: 'Managing dependencies', url: 'https://go.dev/doc/modules/managing-dependencies', kind: 'official' },
    { title: 'Go vulnerability management', url: 'https://go.dev/doc/security/vuln/', kind: 'official' },
    { title: 'Russ Cox: Minimal Version Selection', url: 'https://research.swtch.com/vgo-mvs', kind: 'blog', note: 'The 2018 design article behind MVS.' },
  ],
  thinking: {
    model: md(
      'Your `go.mod` is a list of floors, not ceilings: each `require` line says "at least this version", and the build uses the highest floor anyone in the graph set. Versions move only when someone raises a floor, so every upgrade is a deliberate, reviewable diff.',
    ),
    questions: [
      'Why is this module in my build at all? (`go mod why -m`)',
      'Which version will MVS actually pick, and which `go.mod` set that floor?',
      'Is this upgrade a patch, a minor, or a new major version with a different import path?',
      'Does govulncheck say the vulnerable code is actually reachable from mine?',
      'Is this `replace` meant to ship, or only to make my laptop work today?',
    ],
    approach: [
      'Look before you change: `go list -m -u all` shows what is behind, and `go mod why` explains anything surprising.',
      'Change one dependency (or one coherent group) at a time with `go get mod@version`, then `go mod tidy`.',
      'Read the `go.mod` and `go.sum` diff and note every module that moved as a side effect, not only the one you named.',
      'Build, run the tests and govulncheck; read the changelog of anything that crossed a minor version.',
      'Land it as its own commit so a bad upgrade can be reverted without unpicking feature work.',
    ],
    rulesOfThumb: [
      '`go get -u=patch ./...` is the routine low-risk sweep; a blanket `-u` belongs in a reviewed PR of its own.',
      'A directory `replace` is a local experiment. A `replace` to a published fork version can be committed, with a comment saying why and when it goes away.',
      'Prefer raising a floor over `exclude`: `exclude` only applies in the main module and hides the problem from everyone downstream.',
      'If `go.sum` changed and you did not change any versions, stop and find out why before committing.',
    ],
    misconceptions: [
      {
        myth: 'Go picks the newest version that satisfies the constraints, like many other package managers.',
        reality: 'MVS picks the highest minimum that some `go.mod` declares, never a newer release. A new upstream version changes nothing until a `go.mod` asks for it.',
      },
      {
        myth: '`go.sum` is a lock file that decides which versions are used.',
        reality: '`go.mod` decides versions; `go.sum` only holds checksums so the go command can verify what it downloads.',
      },
    ],
    models: ['change-one-thing', 'reversible-decisions'],
  },
}
