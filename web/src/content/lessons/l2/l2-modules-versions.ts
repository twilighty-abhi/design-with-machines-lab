import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const starterHelpers = `package main

import (
	"cmp"
	"fmt"
	"strconv"
	"strings"
)

// Graph maps "path@version" to the "path@version" requirements in that
// version's go.mod.
type Graph map[string][]string

// compareVersions compares "vX.Y.Z" versions numerically.
func compareVersions(a, b string) int {
	pa, pb := strings.Split(a[1:], "."), strings.Split(b[1:], ".")
	for i := range 3 {
		x, _ := strconv.Atoi(pa[i])
		y, _ := strconv.Atoi(pb[i])
		if c := cmp.Compare(x, y); c != 0 {
			return c
		}
	}
	return 0
}
`

const exerciseMain = `
func main() {
	g := Graph{
		"app@v1.0.0":  {"log@v1.2.0", "http@v1.4.0"},
		"log@v1.2.0":  {"fmtx@v1.1.0"},
		"http@v1.4.0": {"log@v1.3.0"},
		"log@v1.3.0":  {"fmtx@v1.1.0"},
	}
	fmt.Println(BuildList(g, "app@v1.0.0"))
}`

export const lesson: Lesson = {
  id: 'l2-modules-versions',
  moduleId: 'l2-m16-modules',
  title: 'Versions, MVS and major versions',
  minutes: 14,
  glossary: ['mvs', 'semantic-import-versioning', 'pseudo-version', 'module-path', 'go-mod', 'toolchain-directive'],
  objectives: [
    'Read semantic versions, pre-releases and pseudo-versions, and compare them correctly',
    'Explain minimal version selection and predict the version Go selects for each module',
    'Apply semantic import versioning: why v2+ modules end in /v2, and how v1 and v2 can coexist',
    'Explain what the go and toolchain lines in go.mod control',
  ],
  skills: ['fundamentals', 'production'],
  intro: md(
    "Every module version is a **semantic version**: `vMAJOR.MINOR.PATCH`. Patch releases fix bugs, minor releases add backward-compatible features, and a new major version may break callers. Go builds its whole dependency story on taking that promise seriously.",
    "Two rules follow. First, **minimal version selection (MVS)**: if your module needs `log v1.2.0` and a dependency needs `log v1.3.0`, Go uses `v1.3.0`, the *lowest version that satisfies everyone*, never \"the newest available\". Builds therefore don't change when someone publishes a release, so no lock file is needed. Second, **semantic import versioning**: an incompatible `v2` is a *different module* with a different import path (`example.com/geo/v2`), so v1 and v2 can even be used side by side in one program.",
  ),
  analogy: md(
    "MVS is a group booking a minibus: each passenger states the **minimum** number of seats they need (\"at least 12\"), and the organiser books the largest of those minimums, not the biggest bus in the catalogue. Booking the same way tomorrow gives the same bus, even if a bigger model came out overnight. A major version is a **new route number**: the 42 and the 42X may share a terminus name, but they're different lines, and you can ride both on the same day.",
  ),
  visual: {
    spec: { kind: 'modgraph', props: { preset: 'basic' } },
    caption: md(
      "The Go Modules Reference example. A needs C ≥ v1.3.0 and B needs C ≥ v1.4.0, so MVS selects **v1.4.0**: the highest of the minimums, not the newest release (v1.5.0 exists but nobody requires it). C v1.3.0 is still visited, because its own requirements count. Toggle the `go get` to see an upgrade pull D up as well.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'modgraph', props: { preset: 'major' } },
      caption: md(
        "Semantic import versioning: `example.com/c` and `example.com/c/v2` are different module paths, so MVS selects a version of each independently and both end up in the build. Upgrading the v1 line never touches v2.",
      ),
    },
  ],
  internals: md(
    "### Version syntax",
    "- `v1.4.2`: release. `v1.5.0-rc.1`: **pre-release**, ordered *before* `v1.5.0`. Comparison is numeric per field: `v1.10.0` > `v1.9.3`.\n- `v0.x.y`: no compatibility promise yet. `v1.0.0` is the first stable API.\n- `v0.0.0-20240115093000-1a2b3c4d5e6f`: a **pseudo-version**, generated for a commit without a tag (base version, UTC timestamp, commit hash).\n- `v2.0.0+incompatible`: a v2+ tag in a repository that never adopted modules (no `go.mod`).",
    "### Minimal version selection",
    "Starting from the main module, the go command walks the requirement graph, reading the `go.mod` of every module version it reaches, and then keeps, for each module path, the **highest version anyone required**. That is the minimum version that satisfies every requirement. Upgrading is always an explicit act (`go get m@v1.4.0`), which raises a requirement; the result is deterministic given the `go.mod` files. (Modules declaring `go 1.17` or later also get *graph pruning*: the go command skips loading some `go.mod` files of indirect dependencies that can't affect the result, which is why `go.mod` lists indirect requirements explicitly.)",
    "### Semantic import versioning",
    "If a module's major version is 2 or higher, its module path **must** end in `/vN`, and so must every import path of its packages: `module example.com/geo/v2` and `import \"example.com/geo/v2/geohash\"`. Releasing `v2.0.0` with an unchanged module path is rejected by the go command. v0 and v1 have no suffix. Because v1 and v2 have different paths, MVS treats them as unrelated modules, and both can be in one build.",
    "### The go and toolchain lines",
    "- `go 1.27` declares the **minimum Go version** needed to use the module. Since Go 1.21 this is enforced: an older toolchain refuses to build it. It also sets the **language version** for the module's files, which gates features (range over int needs 1.22, generic methods 1.27) and some semantics (per-iteration loop variables apply to modules declaring 1.22+).\n- `toolchain go1.27.5` (optional) names the toolchain to prefer when this is the main module. With the default `GOTOOLCHAIN=auto`, if the local go command is older than the `go` or `toolchain` line requires, it downloads and runs the right release (itself fetched as a module, `golang.org/toolchain`). In dependencies, toolchain lines are ignored.\n- `go get go@1.27.5` updates the `go` line; upgrading a dependency whose `go` line is newer raises yours too.",
  ),
  deepDive: md(
    "### Recorded errors (go1.27.5)",
    "With `GOTOOLCHAIN=local` (never download), a module whose `go` line is newer than the toolchain:",
    fence(`go: go.mod requires go >= 1.28 (running go 1.27.5; GOTOOLCHAIN=local)`, 'text'),
    "A module that declares `go 1.21` but uses range-over-int (a Go 1.22 feature):",
    fence(`./main.go:6:17: cannot range over 3 (untyped int constant): requires go1.22 or later (-lang was set to go1.21; check go.mod)`, 'text'),
    "### Releasing v2 (static)",
    fence(`// go.mod on the main branch, after the breaking change
module example.com/geo/v2

go 1.27

// callers opt in explicitly:
import "example.com/geo/v2/geohash"`),
    "Update every import inside the module to the `/v2` path, tag `v2.0.0`, and keep v1 on a branch if you'll patch it. Callers on v1 are unaffected until they change their import paths. Read the Go blog's *Go Modules: v2 and Beyond* before doing this for real.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// parse splits "v1.10.2" into [1 10 2]. Pre-release and build
// suffixes are left out to keep the example short.
func parse(v string) [3]int {
	var n [3]int
	for i, part := range strings.SplitN(strings.TrimPrefix(v, "v"), ".", 3) {
		n[i], _ = strconv.Atoi(part)
	}
	return n
}

func compareVersions(a, b string) int {
	pa, pb := parse(a), parse(b)
	for i := range pa {
		if c := cmp.Compare(pa[i], pb[i]); c != 0 {
			return c
		}
	}
	return 0
}

// modulePath returns the module path a release must declare.
func modulePath(base, version string) string {
	if major := parse(version)[0]; major >= 2 {
		return fmt.Sprintf("%s/v%d", base, major)
	}
	return base
}

func main() {
	versions := []string{"v1.2.0", "v1.10.0", "v0.9.1", "v2.0.0", "v1.9.3"}

	lexical := slices.Clone(versions)
	slices.Sort(lexical)
	fmt.Println("as strings:", lexical)

	slices.SortFunc(versions, compareVersions)
	fmt.Println("as semver: ", versions)

	for _, v := range []string{"v0.9.1", "v1.10.0", "v2.0.0", "v3.1.4"} {
		fmt.Println(v, "->", modulePath("example.com/geo", v))
	}
}`,
    expectedOutput: `as strings: [v0.9.1 v1.10.0 v1.2.0 v1.9.3 v2.0.0]
as semver:  [v0.9.1 v1.2.0 v1.9.3 v1.10.0 v2.0.0]
v0.9.1 -> example.com/geo
v1.10.0 -> example.com/geo
v2.0.0 -> example.com/geo/v2
v3.1.4 -> example.com/geo/v3`,
  },
  walkthrough: [
    { lines: [11, 19], text: "`parse` turns `v1.10.2` into three integers. Real semver also handles pre-release suffixes (`-rc.1`) and build metadata; `golang.org/x/mod/semver` implements the full rules." },
    { lines: [21, 29], text: "`compareVersions` compares field by field, numerically, returning -1, 0 or +1 (the shape `slices.SortFunc` wants)." },
    { lines: [31, 37], text: "Semantic import versioning in one function: majors 0 and 1 use the base path, 2 and up append `/vN`." },
    { lines: [42, 44], text: "Sorting version strings as text puts `v1.10.0` before `v1.2.0`: wrong." },
    { lines: [46, 47], text: "Numeric comparison gives the true order. MVS relies on exactly this ordering when it picks the highest required version." },
    { lines: [49, 51], text: "The module path each release must declare in its `go.mod`." },
  ],
  mistakes: [
    {
      title: 'Tagging v2.0.0 without changing the module path',
      wrong: `// go.mod
module example.com/geo

$ git tag v2.0.0`,
      right: `// go.mod
module example.com/geo/v2

$ git tag v2.0.0`,
      explanation: "A module with a `go.mod` whose path lacks `/v2` can't be required at `v2.x.y`; the go command rejects the version as invalid because the module path must match the major version. Change the module path (and the module's own internal imports) to end in `/v2` before tagging.",
    },
    {
      title: 'Comparing versions as strings',
      wrong: `if latest > current { // "v1.10.0" > "v1.9.0" is false!
	upgrade()
}`,
      right: `if semver.Compare(latest, current) > 0 { // golang.org/x/mod/semver
	upgrade()
}`,
      explanation: "Lexical comparison breaks as soon as a field reaches two digits, and it ignores pre-release rules. Compare numerically, ideally with `golang.org/x/mod/semver`, the package the go command itself uses.",
    },
    {
      title: 'Using a language feature newer than the go line',
      wrong: `// go.mod: go 1.21
for i := range 3 {
	fmt.Println(i)
}`,
      right: `// go.mod: go 1.22 or later
for i := range 3 {
	fmt.Println(i)
}`,
      explanation: md(
        "The `go` line sets the language version, even if your toolchain is newer:",
        fence(`./main.go:6:17: cannot range over 3 (untyped int constant): requires go1.22 or later (-lang was set to go1.21; check go.mod)`, 'text'),
        "Raise the line with `go get go@1.22` (or later), knowing that it also raises the minimum Go version for everyone using your module.",
      ),
    },
  ],
  bestPractices: [
    "Follow semver strictly: never break the API in a minor or patch release.",
    "Stay on v0 until the API is stable; avoid v2+ unless a break is truly necessary, since every major bump forces callers to change imports.",
    "Set the `go` line to the oldest Go version you actually support and test with, not automatically the newest.",
    "Commit the `toolchain` line only if you want contributors to use a specific release.",
    "Upgrade dependencies explicitly with `go get m@version`; MVS will never surprise you with a newer version on its own.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Your module requires `log v1.2.0`. Your dependency `http` requires `log v1.3.0`. `log v1.5.0` is the latest release. Which version is used?',
      options: ['v1.2.0', 'v1.3.0', 'v1.5.0', 'The build fails with a version conflict'],
      answer: 1,
      explanation: "MVS picks the highest version that anyone *requires*, which is the minimum that satisfies everyone: v1.3.0. It never picks a version nobody asked for.",
    },
    {
      kind: 'mcq',
      prompt: 'Which import path refers to a package in version 3 of the module `github.com/acme/geo`?',
      options: [
        '`github.com/acme/geo/geohash` with `@v3` in go.mod',
        '`github.com/acme/geo/v3/geohash`',
        '`github.com/acme/geo/geohash/v3`',
        '`v3.github.com/acme/geo/geohash`',
      ],
      answer: 1,
      explanation: "The major version suffix belongs to the **module path**, so it comes right after it, before the package directory.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	vs := []string{"v1.9.0", "v1.10.0", "v1.2.0"}
	slices.Sort(vs)
	fmt.Println(vs)
	fmt.Println("v1.10.0" > "v1.9.0")
}`,
      answer: `[v1.10.0 v1.2.0 v1.9.0]
false`,
      explanation: "String comparison goes character by character: `1` < `2` < `9`, so `v1.10.0` sorts first and compares as smaller than `v1.9.0`. Versions need numeric comparison.",
    },
    {
      kind: 'mcq',
      prompt: 'Your module\'s go.mod says `go 1.27.5`. You run `go build` with an installed go1.26.3 and the default `GOTOOLCHAIN=auto`. What happens?',
      options: [
        'The build ignores the line and compiles with 1.27.5',
        'The go command downloads the go1.27.5 toolchain and uses it for the build',
        'Compilation errors appear wherever 1.27 features are used',
        'The go line is lowered to 1.26 automatically',
      ],
      answer: 1,
      explanation: "Since Go 1.21 the `go` line is a hard minimum. With `GOTOOLCHAIN=auto` the go command switches to a new enough toolchain; with `GOTOOLCHAIN=local` it fails with `go.mod requires go >= 1.27.5`.",
    },
  ],
  exercises: [
    {
      id: 'l2-modules-versions-ex1',
      title: 'Implement minimal version selection',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `BuildList(g Graph, root string) map[string]string`. `g` maps a module version like `\"log@v1.2.0\"` to the requirements listed in that version's go.mod. Return, for every module path reachable from `root`, the version MVS selects:",
        "1. Walk the graph from `root`, visiting each `path@version` once, and follow the requirements of **every** version you reach (not just the ones that end up selected).\n2. For each path, keep the **highest** version seen, comparing with the provided `compareVersions`.",
        "The result includes `root` itself. The graph may contain cycles.",
      ),
      starter: starterHelpers + `
// BuildList runs minimal version selection from root ("path@version")
// and returns the selected version of every module path it reaches.
func BuildList(g Graph, root string) map[string]string {
	// TODO
	return nil
}
` + exerciseMain,
      solution: starterHelpers + `
// BuildList runs minimal version selection from root ("path@version")
// and returns the selected version of every module path it reaches.
func BuildList(g Graph, root string) map[string]string {
	selected := map[string]string{}
	visited := map[string]bool{}
	var visit func(mv string)
	visit = func(mv string) {
		if visited[mv] {
			return
		}
		visited[mv] = true
		path, version, _ := strings.Cut(mv, "@")
		if cur, ok := selected[path]; !ok || compareVersions(version, cur) > 0 {
			selected[path] = version
		}
		for _, req := range g[mv] {
			visit(req)
		}
	}
	visit(root)
	return selected
}
` + exerciseMain,
      hints: [
        "Use a `visited map[string]bool` keyed by the full `path@version`, so cycles terminate and each version's go.mod is read once.",
        "`strings.Cut(mv, \"@\")` splits a node into path and version. Update `selected[path]` when there is no entry yet or the new version compares higher.",
        "A recursive closure works well: declare `var visit func(string)` first, then assign it, so it can call itself.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"testing"
)

func check(t *testing.T, name string, g Graph, root string, want map[string]string) {
	t.Helper()
	if got := BuildList(g, root); !maps.Equal(got, want) {
		t.Errorf("%s:\\n got  %v\\n want %v", name, got, want)
	}
}

func TestBuildList(t *testing.T) {
	check(t, "no deps", Graph{}, "app@v1.0.0", map[string]string{"app": "v1.0.0"})

	check(t, "highest required version wins", Graph{
		"app@v1.0.0":  {"log@v1.2.0", "http@v1.4.0"},
		"log@v1.2.0":  {"fmtx@v1.1.0"},
		"http@v1.4.0": {"log@v1.3.0"},
		"log@v1.3.0":  {"fmtx@v1.1.0"},
	}, "app@v1.0.0", map[string]string{"app": "v1.0.0", "log": "v1.3.0", "http": "v1.4.0", "fmtx": "v1.1.0"})

	check(t, "numeric, not lexical, comparison", Graph{
		"app@v1.0.0": {"a@v1.0.0", "b@v1.0.0"},
		"a@v1.0.0":   {"c@v1.9.0"},
		"b@v1.0.0":   {"c@v1.10.0"},
	}, "app@v1.0.0", map[string]string{"app": "v1.0.0", "a": "v1.0.0", "b": "v1.0.0", "c": "v1.10.0"})

	check(t, "requirements of every reached version count", Graph{
		"app@v1.0.0": {"d@v1.3.0", "c@v1.0.0"},
		"c@v1.0.0":   {"d@v1.4.0"},
		"d@v1.3.0":   {"e@v1.2.0"},
		"d@v1.4.0":   {"e@v1.1.0"},
	}, "app@v1.0.0", map[string]string{"app": "v1.0.0", "c": "v1.0.0", "d": "v1.4.0", "e": "v1.2.0"})

	check(t, "cycles terminate", Graph{
		"app@v1.0.0": {"a@v1.1.0"},
		"a@v1.1.0":   {"app@v1.0.0", "b@v1.0.0"},
		"b@v1.0.0":   {"a@v1.0.0"},
	}, "app@v1.0.0", map[string]string{"app": "v1.0.0", "a": "v1.1.0", "b": "v1.0.0"})
}`,
      },
      expectedOutputDescription: '`TestBuildList` passes; the program prints `map[app:v1.0.0 fmtx:v1.1.0 http:v1.4.0 log:v1.3.0]`.',
    },
  ],
  summary: [
    'Module versions are semantic versions; compare them numerically, with pre-releases before releases.',
    'MVS selects, for each module, the highest version any reached go.mod requires: deterministic, and never newer than asked for.',
    'Major versions 2+ change the module path (/v2), so they are separate modules that can coexist.',
    'The go line is the minimum Go version and the language version; the toolchain line suggests a toolchain for the main module.',
    'With GOTOOLCHAIN=auto, the go command fetches a newer toolchain when a go.mod requires it.',
  ],
  furtherReading: [
    { title: 'Go Modules Reference: Minimal version selection', url: 'https://go.dev/ref/mod#minimal-version-selection', kind: 'official' },
    { title: 'Go Modules Reference: Major version suffixes', url: 'https://go.dev/ref/mod#major-version-suffixes', kind: 'official' },
    { title: 'Go Toolchains', url: 'https://go.dev/doc/toolchain', kind: 'official' },
    { title: 'Go blog: Go Modules: v2 and Beyond', url: 'https://go.dev/blog/v2-go-modules', kind: 'blog' },
    { title: 'Russ Cox: Minimal Version Selection', url: 'https://research.swtch.com/vgo-mvs', kind: 'blog', note: 'The 2018 design article; the core algorithm is unchanged.' },
  ],
  thinking: {
    model:
      'Each `require` line is a floor, not a wish: "at least this version". The build uses the highest floor anyone in the graph set, and nothing newer, so builds only change when somebody edits a `go.mod`. A new major version is a different module altogether, with its own path.',
    questions: [
      'What is the highest version of this module required anywhere in the graph?',
      'Is the change I am making breaking? Then it needs a new major version and a `/vN` path.',
      'Is this a release, a pre-release or a pseudo-version pointing at a commit?',
      'Can v1 and v2 of this module end up in the same build, and is that acceptable?',
      'Do my `go` and `toolchain` lines match the features I use and the toolchain CI runs?',
    ],
    approach: [
      'To predict a selected version, collect every requirement for the module across reachable `go.mod` files and take the highest.',
      'Compare versions numerically by major, minor and patch; a pre-release sorts before its release.',
      'For a breaking change to a v1+ library, change the module path to `/v2`, update imports, and tag `v2.0.0`.',
      'Keep the `go` line at the minimum version you truly need; bump it deliberately when you adopt a newer feature.',
    ],
    rulesOfThumb: [
      'MVS means you never get a version newer than someone asked for; upgrades happen only through `go get`.',
      'Avoid depending on pseudo-versions in released libraries; ask upstream for a tag.',
      'Raising the `go` line in a library forces that minimum on every consumer; do it only with reason.',
      'v0 promises nothing: minor bumps may break you, so read changelogs before upgrading.',
    ],
    misconceptions: [
      {
        myth: 'Go picks the newest available version of each dependency.',
        reality: 'MVS picks the highest version that some `go.mod` in the graph requires, which is usually older than the newest release.',
      },
      {
        myth: 'Tagging `v2.0.0` is enough to release version 2.',
        reality: 'A v2+ module must also change its module path to end in `/v2`, or the go command will not treat it as v2.',
      },
    ],
    models: ['reversible-decisions', 'boundaries-and-contracts', 'data-outlives-code'],
  },
}
