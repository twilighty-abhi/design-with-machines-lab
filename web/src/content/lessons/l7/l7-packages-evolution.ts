import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7a.ts'

export const lesson: Lesson = {
  id: 'l7-packages-evolution',
  moduleId: 'l7-m06-maintainable-packages',
  title: 'Evolving a module safely',
  minutes: 14,
  glossary: ['semantic-import-versioning', 'go-fix-inline', 'sd-breaking-change', 'module-path', 'exported-identifier'],
  objectives: [
    'Classify API changes as compatible or breaking under semantic versioning',
    'Add features compatibly: new functions, option structs with useful zero values, optional interfaces',
    'Deprecate with a standard `Deprecated:` paragraph and `//go:fix inline` so tools migrate callers',
    'Know when and how to publish a /v2 module, and what `retract` is for',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Go modules follow **semantic versioning**: `vMAJOR.MINOR.PATCH`. A patch fixes bugs, a minor version adds API compatibly, and a major version may break it. Go adds one rule other ecosystems don't have, **semantic import versioning**: from v2 on, the major version is part of the module path (`example.com/slug/v2`). A breaking change is effectively a new module, and both versions can live in one build.",
    "That makes breaking changes expensive on purpose. The everyday skill is evolving a v1 API for years without breaking anyone: adding instead of changing, deprecating instead of deleting, and knowing which innocent-looking edits are actually breaking.",
    "The standard library is the model: under the Go 1 compatibility promise, code written for Go 1.0 still compiles, yet the library keeps growing (`errors.Join`, `slices`, `iter`, `rand.Text`). The API side of this, for HTTP and protobuf APIs, is covered in the system design track's [API versioning and evolution](/lesson/b2-api-versioning-evolution).",
  ),
  analogy: md(
    "A published API is a street address. You can add a floor to the building, open a side entrance, or put a sign on the old door saying \"please use the new entrance\". You can't move the building overnight without every map, taxi and delivery driver failing. If you truly must move, you open at a *new* address and keep the old one running until people have moved: that's `/v2`.",
  ),
  internals: md(
    "### Compatible changes (minor version)",
    "- Adding a new package, function, type, method on a concrete type, or constant.\n- Adding a field to a struct, *if* callers use keyed literals and the struct remains comparable when it was before.\n- Adding a function with more options next to an existing one (`MakeWith` beside `Make`).\n- Adding an *optional* interface that callers detect with a type assertion.",
    "### Breaking changes (major version)",
    "- Removing or renaming any exported identifier; changing a function signature, even adding a parameter.\n- **Adding a method to an interface**: every external implementation stops compiling.\n- Adding a field to a struct that callers build with unkeyed literals, or adding a non-comparable field (slice, map, func) to a struct people compare with `==` or use as a map key.\n- Changing documented behavior callers rely on, even with identical signatures.",
    "Recorded output (Go 1.27.5) for the two most common surprises:",
    fence(`./main.go:17:16: cannot use mem{} (value of struct type mem) as Store value in variable declaration: mem does not implement Store (missing method Close)
./main.go:18:17: too few values in struct literal of type Point`, 'text'),
    "### Deprecation",
    "A paragraph starting with `Deprecated:` in a doc comment is the convention tools understand: pkg.go.dev hides the symbol by default, and editors and linters such as gopls and staticcheck flag uses. Deprecated identifiers stay; removing them would be breaking. Adding a `//go:fix inline` directive to a deprecated function whose body is a call to its replacement lets `go fix` rewrite callers. Recorded with the Go 1.27.5 toolchain:",
    fence(`$ go fix -diff ./app
--- app/main.go (old)
+++ app/main.go (new)
@@ -7,5 +7,5 @@
 )

 func main() {
-	fmt.Println(slug.Slugify("The Go Programming Language"))
+	fmt.Println(slug.Make("The Go Programming Language"))
 }`, 'text'),
    "### Major versions",
    fence(`// go.mod of the new major version
module example.com/slug/v2

// callers
import "example.com/slug/v2"`),
    "Publish v2 by changing the module path (in a `v2/` subdirectory or on a branch) and tagging `v2.0.0`. v1 and v2 can be imported side by side, which allows gradual migration. Before doing it, ask whether a new function or package in v1 would do; most \"v2s\" could have been additions.",
    "### Retracting a bad release",
    "A `retract` directive in `go.mod` (Go 1.16+) marks published versions as not to be used, for example a release with a critical bug. `go get` skips retracted versions and `go list -m -u` reports them. You can't delete a version from the module proxy, so retracting and publishing a fix is the way out.",
  ),
  deepDive: md(
    "### Tools that check compatibility",
    "`gorelease` (in `golang.org/x/exp`) compares your module with its last release and suggests the next version number; `apidiff` (also in `golang.org/x/exp`) reports incompatible API changes between two versions. Run one in CI for libraries with external users.",
    "### v0 and pre-releases",
    "`v0.x.y` carries no compatibility promise, which is the right state while an API is still being discovered. Pre-release tags such as `v1.2.0-rc.1` are not chosen by `go get example.com/slug@latest` while any release version exists; callers must ask for them explicitly.",
    "### Inside a single module",
    "For packages only your own module uses (especially under `internal/`), you can change APIs freely: every caller is in the same commit and the compiler finds them all. Compatibility discipline matters at module boundaries and for packages other teams import.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strings"
)

// ======== package slug, now at v1.4 ========

// Options configures MakeWith. The zero value gives Make's behavior,
// so fields can be added in later minor versions.
type Options struct {
	Sep    string // separator; "" means "-"
	MaxLen int    // 0 means no limit (added in v1.4)
}

// Make returns a lower-case, hyphen-separated slug for title.
func Make(title string) string { return MakeWith(title, Options{}) }

// MakeWith is like Make but configurable.
func MakeWith(title string, o Options) string {
	sep := o.Sep
	if sep == "" {
		sep = "-"
	}
	words := strings.FieldsFunc(strings.ToLower(title), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
	s := strings.Join(words, sep)
	if o.MaxLen > 0 && len(s) > o.MaxLen {
		s = strings.TrimRight(s[:o.MaxLen], sep)
	}
	return s
}

// Slugify returns a slug for title.
//
// Deprecated: Use Make. Slugify remains for compatibility.
//
//go:fix inline
func Slugify(title string) string { return Make(title) }

// Store saves slugs. Adding a method here would break every implementation.
type Store interface {
	Put(slug string) error
}

// Deleter is an optional capability, added in v1.4.
type Deleter interface {
	Delete(slug string) error
}

var ErrUnsupported = errors.New("store does not support delete")

// Remove deletes slug if the store supports it.
func Remove(s Store, slug string) error {
	if d, ok := s.(Deleter); ok {
		return d.Delete(slug)
	}
	return ErrUnsupported
}

// ======== callers ========

type oldStore struct{} // written against v1.0, never updated

func (oldStore) Put(string) error { return nil }

type newStore struct{ oldStore } // updated to use the new capability

func (newStore) Delete(s string) error {
	fmt.Println("deleted", s)
	return nil
}

func main() {
	fmt.Println(Slugify("Hello,  World!"))
	fmt.Println(Make("Domain-Driven Design"))
	fmt.Println(MakeWith("Domain-Driven Design", Options{Sep: "_", MaxLen: 14}))
	fmt.Println(Remove(oldStore{}, "x"))
	fmt.Println(Remove(newStore{}, "y"))
}`,
    expectedOutput: `hello-world
domain-driven-design
domain_driven
store does not support delete
deleted y
<nil>`,
  },
  walkthrough: [
    { lines: [11, 16], text: "An **options struct whose zero value means \"old behavior\"**. `MaxLen` was added in a minor release; callers who never set it see no change, and callers using keyed literals (`Options{Sep: \"_\"}`) keep compiling." },
    { lines: [18, 35], text: "`Make` keeps its v1.0 signature and now delegates to `MakeWith`. New capability arrived as a **new function**, not a new parameter on `Make`, which would have broken every call." },
    { lines: [37, 42], text: "**Deprecation done right**: the function stays, its doc has a `Deprecated:` paragraph naming the replacement, and `//go:fix inline` lets `go fix` rewrite callers to `Make` automatically." },
    { lines: [44, 62], text: "**Optional interfaces** instead of growing `Store`. Old implementations still satisfy `Store`; `Remove` discovers the new capability with a type assertion, the same technique `io.Copy` uses for `io.WriterTo`." },
    { lines: [64, 83], text: "Callers from different eras coexist. The deprecated call still works, the old store compiles and gets a clear error from `Remove`, and the new store is used through its `Delete`." },
  ],
  mistakes: [
    {
      title: 'Adding a parameter to an exported function',
      wrong: `// v1.3
func Make(title string) string
// v1.4
func Make(title string, maxLen int) string`,
      right: `func Make(title string) string { return MakeWith(title, Options{}) }
func MakeWith(title string, o Options) string`,
      explanation: "Every existing call `slug.Make(t)` stops compiling. Add a new function (or an options form) and keep the old one delegating to it.",
    },
    {
      title: 'Adding a method to a published interface',
      wrong: `type Store interface {
	Put(slug string) error
	Delete(slug string) error // added in v1.4
}`,
      right: `type Store interface{ Put(slug string) error }
type Deleter interface{ Delete(slug string) error }`,
      explanation: "Every type outside your module that implemented `Store` now fails with `missing method Delete`. Add an optional interface and detect it with a type assertion.",
    },
    {
      title: 'Deleting a deprecated function in a minor release',
      wrong: `// v1.5: removed Slugify, it was deprecated anyway`,
      right: `// Deprecated: Use Make. Slugify remains for compatibility.
//
//go:fix inline
func Slugify(title string) string { return Make(title) }`,
      explanation: "Deprecation is a signal, not permission to remove. Removing an exported identifier is a breaking change that requires a new major version (a new module path).",
    },
    {
      title: 'Publishing v2.0.0 without changing the module path',
      wrong: `// go.mod still says: module example.com/slug
$ git tag v2.0.0`,
      right: `// go.mod: module example.com/slug/v2
$ git tag v2.0.0`,
      explanation: "For v2+, the module path must end in `/vN`. Without it the go command treats the tag as `+incompatible` (for pre-modules repos) or refuses it, and callers can't import both majors side by side.",
    },
  ],
  bestPractices: [
    "Prefer additions: new functions, new packages, optional interfaces, new struct fields with zero-value defaults.",
    "Deprecate with a `Deprecated:` paragraph naming the replacement; add `//go:fix inline` when the old function just calls the new one.",
    "Never add methods to published interfaces; never change exported signatures in a minor release.",
    "Stay on v0 while the API is still moving; publish /v2 only when additions truly can't express the change.",
    "Use `retract` for bad releases and run an API-compatibility check (gorelease or apidiff) in CI for libraries.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which change can ship in a minor release of a v1 module?',
      options: [
        'Adding a method to an exported interface',
        'Adding an exported function `ParseWith(s string, o Options)` next to `Parse(s string)`',
        'Renaming `Parse` to `ParseString`',
        'Adding a `[]string` field to a struct that callers use as a map key',
      ],
      answer: 1,
      explanation: "A new function breaks nobody. The others break implementers, callers, or comparability (structs with slice fields can't be compared or used as map keys).",
    },
    {
      kind: 'predict',
      prompt: 'An optional capability detected at run time. What is printed?',
      code: `package main

import "fmt"

type Store interface{ Put(k string) }
type Flusher interface{ Flush() int }

type v1 struct{}

func (v1) Put(string) {}

type v2 struct{ v1 }

func (v2) Flush() int { return 3 }

func flush(s Store) int {
	if f, ok := s.(Flusher); ok {
		return f.Flush()
	}
	return -1
}

func main() {
	fmt.Println(flush(v1{}), flush(v2{}))
}`,
      answer: '-1 3',
      explanation: "`v2` embeds `v1` (so it still satisfies `Store`) and adds `Flush`. The type assertion finds the capability only where it exists; old implementations keep working.",
    },
    {
      kind: 'findbug',
      prompt: 'This struct is public and callers build it as `Point{1, 2}`. Which v1.4 change breaks them?',
      code: `// Point is a 2D coordinate.
type Point struct {
	X, Y int
	Z    int // added in v1.4
}

// Origin returns the zero point.
func Origin() Point { return Point{} }`,
      bugLines: [4],
      explanation: "Unkeyed literals must list every field, so `Point{1, 2}` now fails with `too few values in struct literal of type Point`. Adding fields is only compatible for callers using keyed literals, which is why `go vet` warns about unkeyed literals of imported struct types.",
    },
    {
      kind: 'mcq',
      prompt: 'You must make an incompatible change to `example.com/slug`. What does publishing v2 involve?',
      options: [
        'Tag v2.0.0 on the current module',
        'Change the module path to `example.com/slug/v2`, update internal imports, and tag v2.0.0',
        'Delete v1 tags from the proxy',
        'Add `retract [v1.0.0, v1.9.9]` to go.mod',
      ],
      answer: 1,
      explanation: "Semantic import versioning: the major version is part of the path, so v1 and v2 are different modules that can coexist. Retract is for bad releases, not for majors.",
    },
  ],
  exercises: [
    {
      id: 'l7-packages-evolution-ex1',
      title: 'Add a feature without breaking v1 callers',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Parse` (v1.0) turns `\"12.34\"`, `\"-0.50\"` or `\"7\"` into cents. Users now want grouping: `\"1,234.50\"`. Changing `Parse` to accept commas would change behavior callers rely on (some use it to *reject* grouped input), so:",
        "1. Add `ParseWith(s string, o Options) (int64, error)` where `Options{AllowGrouping: true}` accepts groups of exactly three digits after a first group of 1–3 digits (`1,234`, `12,345,678`; not `1,23` or `,123`).\n2. Make `Parse` delegate to `ParseWith(s, Options{})`, with behavior **identical** to v1.0.\n3. Every error must wrap `ErrSyntax`.",
        "The tests pin v1.0 behavior and the new feature.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

var ErrSyntax = errors.New("invalid amount")

// Options configures ParseWith. The zero value behaves like Parse.
type Options struct {
	AllowGrouping bool
}

// Parse converts "12.34" to 1234 cents. Since v1.0.
func Parse(s string) (int64, error) {
	neg := strings.HasPrefix(s, "-")
	t := strings.TrimPrefix(s, "-")
	whole, frac, hasFrac := strings.Cut(t, ".")
	if !digits(whole) || (hasFrac && (len(frac) != 2 || !digits(frac))) {
		return 0, fmt.Errorf("parse %q: %w", s, ErrSyntax)
	}
	if !hasFrac {
		frac = "00"
	}
	n, err := strconv.ParseInt(whole+frac, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("parse %q: %w", s, ErrSyntax)
	}
	if neg {
		n = -n
	}
	return n, nil
}

// ParseWith is like Parse but configurable. Since v1.1.
func ParseWith(s string, o Options) (int64, error) {
	// TODO: implement, then make Parse delegate here
	return 0, nil
}

func digits(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func main() {
	fmt.Println(Parse("12.34"))
	fmt.Println(ParseWith("1,234.50", Options{AllowGrouping: true}))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

var ErrSyntax = errors.New("invalid amount")

// Options configures ParseWith. The zero value behaves like Parse.
type Options struct {
	AllowGrouping bool
}

// Parse converts "12.34" to 1234 cents. Since v1.0.
func Parse(s string) (int64, error) { return ParseWith(s, Options{}) }

// ParseWith is like Parse but configurable. Since v1.1.
func ParseWith(s string, o Options) (int64, error) {
	neg := strings.HasPrefix(s, "-")
	t := strings.TrimPrefix(s, "-")
	whole, frac, hasFrac := strings.Cut(t, ".")
	if o.AllowGrouping && strings.Contains(whole, ",") {
		g, ok := ungroup(whole)
		if !ok {
			return 0, fmt.Errorf("parse %q: %w", s, ErrSyntax)
		}
		whole = g
	}
	if !digits(whole) || (hasFrac && (len(frac) != 2 || !digits(frac))) {
		return 0, fmt.Errorf("parse %q: %w", s, ErrSyntax)
	}
	if !hasFrac {
		frac = "00"
	}
	n, err := strconv.ParseInt(whole+frac, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("parse %q: %w", s, ErrSyntax)
	}
	if neg {
		n = -n
	}
	return n, nil
}

// ungroup turns "12,345,678" into "12345678"; it rejects malformed groups.
func ungroup(s string) (string, bool) {
	parts := strings.Split(s, ",")
	if len(parts[0]) < 1 || len(parts[0]) > 3 {
		return "", false
	}
	for _, p := range parts[1:] {
		if len(p) != 3 {
			return "", false
		}
	}
	return strings.Join(parts, ""), true
}

func digits(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func main() {
	fmt.Println(Parse("12.34"))
	fmt.Println(ParseWith("1,234.50", Options{AllowGrouping: true}))
}`,
      hints: [
        "Move the body of `Parse` into `ParseWith`, then make `Parse` a one-liner: `return ParseWith(s, Options{})`. That guarantees identical v1 behavior.",
        "Only when `o.AllowGrouping` is set and the whole part contains a comma, split on `,`: the first group has 1–3 digits, every later group exactly 3.",
        "After removing the commas, the existing `digits` check catches anything else, and every error path already wraps `ErrSyntax`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"testing"
)

func TestParseV1Unchanged(t *testing.T) {
	ok := map[string]int64{"12.34": 1234, "-0.50": -50, "7": 700, "0.05": 5, "1234.50": 123450}
	for in, want := range ok {
		if got, err := Parse(in); err != nil || got != want {
			t.Errorf("Parse(%q) = %d, %v; want %d, nil", in, got, err, want)
		}
	}
	for _, in := range []string{"", "1,234.50", "1.5", "1.234", "abc", "-", ".50", "1,000"} {
		if _, err := Parse(in); !errors.Is(err, ErrSyntax) {
			t.Errorf("Parse(%q) error = %v, want ErrSyntax (v1 rejects this)", in, err)
		}
	}
}

func TestParseWithGrouping(t *testing.T) {
	g := Options{AllowGrouping: true}
	ok := map[string]int64{"1,234.50": 123450, "12,345,678": 1234567800, "-1,000": -100000, "999": 99900, "1234.00": 123400}
	for in, want := range ok {
		if got, err := ParseWith(in, g); err != nil || got != want {
			t.Errorf("ParseWith(%q) = %d, %v; want %d, nil", in, got, err, want)
		}
	}
	for _, in := range []string{"1,23", ",123", "1234,567", "1,,234", "1,234.5", "1,2a4"} {
		if _, err := ParseWith(in, g); !errors.Is(err, ErrSyntax) {
			t.Errorf("ParseWith(%q) error = %v, want ErrSyntax", in, err)
		}
	}
}

func TestZeroOptionsMatchParse(t *testing.T) {
	for _, in := range []string{"12.34", "1,234.50", "7", "x"} {
		a, errA := Parse(in)
		b, errB := ParseWith(in, Options{})
		if a != b || (errA == nil) != (errB == nil) {
			t.Errorf("Parse(%q)=%d,%v but ParseWith(zero)=%d,%v", in, a, errA, b, errB)
		}
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'Semantic versioning plus semantic import versioning: v2+ is a new module path.',
    'Additions are compatible; removing, renaming, changing signatures and adding interface methods are not.',
    'Grow APIs with new functions, options structs whose zero value keeps old behavior, and optional interfaces.',
    'Deprecate with a Deprecated: paragraph and //go:fix inline; keep the old identifier.',
    'Use retract for bad releases and compatibility tooling in CI for libraries.',
  ],
  furtherReading: [
    { title: 'Go blog: Keeping Your Modules Compatible', url: 'https://go.dev/blog/module-compatibility', kind: 'blog' },
    { title: 'Go blog: Go Modules: v2 and Beyond', url: 'https://go.dev/blog/v2-go-modules', kind: 'blog' },
    { title: 'Module version numbering', url: 'https://go.dev/doc/modules/version-numbers', kind: 'official' },
    { title: 'Go Modules Reference: retract directive', url: 'https://go.dev/ref/mod#go-mod-file-retract', kind: 'spec' },
    { title: 'Go 1 and the Future of Go Programs', url: 'https://go.dev/doc/go1compat', kind: 'official' },
  ],
  thinking: {
    model:
      "A published module is a street address that other people's code already drives to. You can add floors and side doors forever (new functions, new fields whose zero value keeps old behaviour), but moving the building means opening a new address, `/v2`, and keeping the old one standing while everyone moves.",
    questions: [
      "Could any existing caller's code stop compiling, or behave differently, because of this change?",
      'Is this a fix (patch), an addition (minor) or a break (major)?',
      'For an interface, could someone outside implement it, so that a new method breaks them?',
      'Can I add instead of change: a new function, an options field, an optional interface?',
      'How will callers migrate, and can a tool do it for them?',
    ],
    approach: [
      'Classify the change against the breaking list: signatures, removals, interface methods, behaviour.',
      'If it breaks, find the additive version: a new function, a field whose zero value keeps old behaviour, or an optional interface checked with a type assertion.',
      'Deprecate the old identifier with a `Deprecated:` paragraph and, where it forwards cleanly, `//go:fix inline`.',
      'Run an API compatibility check (such as apidiff or gorelease) in CI before tagging.',
      'Only when the design truly cannot evolve, publish a `/v2` module path, and retract any bad release.',
    ],
    rulesOfThumb: [
      'Adding a parameter is always breaking; add a new function instead.',
      'Adding a method to an exported interface breaks every outside implementation.',
      'Deprecated identifiers stay for the life of v1; removal waits for v2.',
      'A behaviour change is breaking even when every signature stays the same.',
    ],
    misconceptions: [
      {
        myth: 'A breaking change only needs a v2.0.0 tag.',
        reality: 'From v2 on, the module path must end in `/v2`; a tag alone leaves the go command and callers confused.',
      },
      {
        myth: 'A deprecated function can be deleted in the next minor release.',
        reality: 'Under semantic versioning, removing exported API requires a new major version.',
      },
    ],
    models: ['reversible-decisions', 'boundaries-and-contracts', 'data-outlives-code'],
  },
}
