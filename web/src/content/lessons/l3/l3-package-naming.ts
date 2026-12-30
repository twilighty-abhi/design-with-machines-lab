import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-package-naming',
  moduleId: 'l3-m02-package-design',
  title: 'Naming and scoping packages',
  minutes: 12,
  glossary: ['package', 'import-path', 'exported-identifier', 'shadowing'],
  objectives: [
    'Name packages with short, lower-case, single-word names that describe what they provide',
    'Name exported identifiers to read well with the package qualifier (http.Client, not http.HTTPClient)',
    'Explain why util, common and helpers packages decay, and what to do instead',
    'Distinguish a package name from its import path and use import aliases only when needed',
    'Avoid shadowing a package name with a local variable',
  ],
  skills: ['fundamentals', 'production'],
  intro: md(
    "Every use of an exported identifier from another package is written with the package name in front of it: `bytes.Buffer`, `http.Get`, `json.NewDecoder`. The package name is part of every name it exports, at every call site, forever. Naming a package is really naming a prefix.",
    "So Go naming advice is about the pair, not the identifier alone. `http.Client` reads well; `http.HTTPClient` says HTTP twice. `ring.New` is enough because the package only makes rings. And a package called `util` gives the reader nothing at all: `util.Parse` parses what?",
    "This lesson covers the conventions from [Effective Go](https://go.dev/doc/effective_go#package-names) and the Go blog's [Package names](https://go.dev/blog/package-names), and the scoping question behind them: what belongs together in one package.",
  ),
  analogy: md(
    "Package names work like department names on office doors. \"Billing\" tells you what you'll find inside, so the people in it can have plain titles: Billing's *Manager*, not Billing's *Billing Manager*. A door labelled \"Miscellaneous\" tells you nothing, so everyone dumps their spare furniture there, and soon nobody can find anything or move anything out without tripping over something else.",
  ),
  internals: md(
    "### Spec guarantees",
    "- The `package` clause gives the **package name**. The import declaration gives the **import path**. They are different things: `import \"math/rand/v2\"` imports a package named `rand`.\n- An import declares the package name in the **file block**, so it is visible only in that file. `import r \"math/rand/v2\"` binds the name `r` instead.\n- A local identifier with the same name **shadows** the package in that scope, exactly like any other nested declaration.\n- Only identifiers starting with an upper-case letter are exported; the package name itself needs no capital.",
    "### Conventions (enforced by review, not the compiler)",
    "- **Lower case, one word, no underscores or mixedCaps**: `strconv`, `httputil`, `filepath`. The compiler accepts `string_utils`; reviewers and linters don't.\n- **The package name matches the last element of the import path**, except for a major-version suffix (`/v2`). Mismatches force readers to look up what name an import binds.\n- **Short and specific nouns** beat long or generic ones. Abbreviate only when the abbreviation is familiar (`fmt`, `strconv`).\n- **No stutter.** Don't repeat the package name in exported names. If a package's main type has the package's name (`list.List`, `ring.Ring`), its constructor can simply be `New`.",
    "### Why util packages rot",
    "A package named for *what it is* (\"utilities\") instead of *what it does* has no boundary, so anything can go in. It grows into a large grab bag that many packages import, which means every edit rebuilds and risks breaking all of them, and its contents tend to import heavy dependencies that every importer then pulls in. Split it by meaning: a `slugify` function belongs in a `slug` package or next to the code that makes URLs, and string helpers that could be general often already exist in `strings` or `slices`.",
  ),
  deepDive: md(
    "### Import aliases",
    "Rename an import only to resolve a collision or a clearly bad name:",
    fence(`import (
	crand "crypto/rand"
	"math/rand/v2"
)`),
    "The alias is local to the file; the package name in `%T` output, error messages and documentation is still `rand`.",
    "### Scoping: what goes in one package",
    "A package should have one purpose that its name can state. Signs it is too big: you can't name it without \"and\", or unrelated tests share fixtures. Signs it is too small: two packages always change together, or one exports internals only so the other can use them. Splitting by **layer** (`models`, `controllers`, `services`) tends to produce the second problem, because one feature touches every layer; splitting by **domain** (`order`, `payment`, `catalog`) usually doesn't.",
    "### Standard library examples",
    "`net/http/httputil` and `net/http/httptest` show how a scoped helper package is named: helpers *for HTTP*, not helpers in general. `io/ioutil` is the cautionary tale: it was deprecated in Go 1.16 and its functions moved to `io` and `os`, where they belonged.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
	"unicode"
)

var generic = map[string]bool{
	"util": true, "utils": true, "common": true, "misc": true,
	"helpers": true, "base": true, "shared": true, "types": true,
}

// problems lists style problems with a package name.
func problems(name string) []string {
	var out []string
	if strings.ContainsRune(name, '_') {
		out = append(out, "contains an underscore")
	}
	if strings.IndexFunc(name, unicode.IsUpper) >= 0 {
		out = append(out, "has upper-case letters")
	}
	if generic[name] {
		out = append(out, "says nothing about what it provides")
	}
	return out
}

// stutters reports whether an exported name starts by repeating its
// package name as a separate word, as in http.HTTPClient.
func stutters(pkg, ident string) bool {
	n := len(pkg)
	return len(ident) > n && strings.EqualFold(ident[:n], pkg) &&
		unicode.IsUpper(rune(ident[n]))
}

func main() {
	for _, name := range []string{"bytes", "string_utils", "userService", "util", "httputil"} {
		verdict := "ok"
		if p := problems(name); len(p) > 0 {
			verdict = strings.Join(p, "; ")
		}
		fmt.Printf("%-13s %s\\n", name, verdict)
	}
	for _, q := range []string{"http.Client", "http.HTTPClient", "config.ConfigLoader", "config.Configuration"} {
		pkg, ident, _ := strings.Cut(q, ".")
		fmt.Printf("%-21s stutter=%v\\n", q, stutters(pkg, ident))
	}
}`,
    expectedOutput: `bytes         ok
string_utils  contains an underscore
userService   has upper-case letters
util          says nothing about what it provides
httputil      ok
http.Client           stutter=false
http.HTTPClient       stutter=true
config.ConfigLoader   stutter=true
config.Configuration  stutter=false`,
  },
  walkthrough: [
    { lines: [9, 12], text: "A small deny-list of names that describe *what kind of code* lives in a package rather than *what it provides*." },
    { lines: [14, 27], text: "`problems` applies the naming conventions: no underscores, no upper case, not generic. None of these are compiler errors; they are what a reviewer would flag." },
    { lines: [29, 35], text: "`stutters` compares the start of the identifier with the package name, ignoring case, and requires the next letter to be upper case so it starts a new word. That is why `Configuration` is fine but `ConfigLoader` is not." },
    { lines: [38, 44], text: "`httputil` passes: it is one lower-case word, and the `http` prefix scopes it (it's a real package, `net/http/httputil`). `util` alone fails." },
    { lines: [45, 48], text: "`strings.Cut` splits `pkg.Ident` at the first dot. `http.HTTPClient` and `config.ConfigLoader` stutter: at the call site they would read `http.HTTPClient{}` and `config.ConfigLoader{}`." },
  ],
  mistakes: [
    {
      title: 'Repeating the package name in exported identifiers',
      wrong: `package config

type ConfigLoader struct{ /* ... */ }

func NewConfigLoader(path string) *ConfigLoader

// call site: config.NewConfigLoader("app.toml")`,
      right: `package config

type Loader struct{ /* ... */ }

func NewLoader(path string) *Loader

// call site: config.NewLoader("app.toml")`,
      explanation: "Callers always see the qualifier, so the package name already says *config*. If `Loader` is the package's main type, `config.New` may be clearer still.",
    },
    {
      title: 'A catch-all util package',
      wrong: `package util

func Slugify(s string) string
func Retry(n int, f func() error) error
func ParseMoney(s string) (int64, error)`,
      right: `package slug    // slug.Make(title)
package retry   // retry.Do(3, fetch)
package money   // money.Parse("12.50")`,
      explanation: "Three unrelated responsibilities share one name and one dependency set. Every package that needs `Slugify` now depends on whatever `Retry` and `ParseMoney` import. Name packages by what they provide, or keep a helper unexported next to its only user.",
    },
    {
      title: 'Shadowing a package with a variable',
      wrong: `u := "https://example.com/a b"
url, err := url.Parse(u)
if err != nil {
	return err
}
fmt.Println(url.Host, url.QueryEscape("a b"))`,
      right: `u, err := url.Parse("https://example.com/a b")
if err != nil {
	return err
}
fmt.Println(u.Host, url.QueryEscape("a b"))`,
      explanation: md(
        "After `url, err := url.Parse(...)`, the name `url` refers to the `*url.URL` variable for the rest of the scope, so the package is unreachable:",
        fence(`./main.go:13:28: url.QueryEscape undefined (type *url.URL has no field or method QueryEscape)`, 'text'),
        "Short package names are good for call sites, which is exactly why they collide with natural variable names. Pick a different variable name (`u`, `target`).",
      ),
    },
  ],
  bestPractices: [
    "Choose short, lower-case, single-word package names that say what the package provides.",
    "Read every exported name with its qualifier: `bytes.Buffer`, `config.Loader`, `ring.New`.",
    "Avoid `util`, `common`, `misc`, `helpers`, `base` and `types`; split by meaning or keep helpers unexported near their user.",
    "Keep the package name equal to the last element of its import path (ignoring a `/vN` suffix).",
    "Alias imports only to resolve a conflict, and don't name variables after packages you use in the same scope.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Package `cache` exports a type for an LRU cache. Which name reads best at call sites?',
      options: ['`cache.CacheLRU`', '`cache.LRUCache`', '`cache.LRU`', '`cache.CacheImpl`'],
      answer: 2,
      explanation: "Call sites read `cache.LRU`, which already says it's a cache. The other options repeat the package name or add meaningless suffixes.",
    },
    {
      kind: 'predict',
      prompt: '`%T` prints a value\'s type with its package qualifier. What does this print?',
      code: `package main

import (
	crand "crypto/rand"
	"fmt"
	"math/rand/v2"
	"net/http/httptest"
)

func main() {
	r := rand.New(rand.NewPCG(1, 2))
	fmt.Printf("%T\\n", r)
	fmt.Printf("%T\\n", crand.Reader)
	fmt.Printf("%T\\n", httptest.NewRecorder())
}`,
      answer: `*rand.Rand
rand.reader
*httptest.ResponseRecorder`,
      explanation: "Type names use the **package name**, not the import path or a local alias. `math/rand/v2` is package `rand`, and `crypto/rand` is also package `rand` even though this file calls it `crand`; its `Reader` variable holds an unexported `rand.reader` value. `net/http/httptest` is package `httptest`.",
    },
    {
      kind: 'findbug',
      prompt: 'This file imports `"path"`, but the function does not compile. Click the line that causes the problem.',
      code: `func clean(paths []string) []string {
	out := make([]string, 0, len(paths))
	for _, path := range paths {
		out = append(out, path.Clean(path))
	}
	return out
}`,
      bugLines: [3],
      explanation: "The loop variable `path` shadows the `path` package inside the loop body, so `path.Clean` is a method lookup on a `string` and fails to compile: `path.Clean undefined (type string has no field or method Clean)`. If nothing else in the file uses the package, you also get `\"path\" imported and not used`. Rename the variable, e.g. `for _, p := range paths`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why do `util` / `common` packages tend to get worse over time?',
      options: [
        'The compiler builds them more slowly than other packages',
        'Their name sets no boundary, so unrelated code accumulates and many packages come to depend on all of it',
        'Go forbids more than ten exported functions per package',
        'They cannot have tests',
      ],
      answer: 1,
      explanation: "A name that doesn't describe a responsibility can't keep anything out. The package grows, gains dependencies, and becomes imported by everything, so changes ripple widely and import cycles become likely.",
    },
  ],
  exercises: [
    {
      id: 'l3-package-naming-ex1',
      title: 'Remove stutter from exported names',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Write `trimStutter(pkg, ident string) string`, which suggests a better exported name for `ident` in package `pkg`:",
        "- If `ident` starts with `pkg` (ignoring case) **and** the next character is an upper-case ASCII letter, return the rest: `trimStutter(\"http\", \"HTTPClient\")` is `\"Client\"`.\n- `New` + package name is a stutter too: `trimStutter(\"ring\", \"NewRing\")` is `\"New\"`.\n- Otherwise return `ident` unchanged. `Configuration` in package `config` stays, and `List` in package `list` stays (there is nothing left to keep).",
      ),
      starter: `package main

import "fmt"

// trimStutter suggests a name for ident that doesn't repeat pkg.
func trimStutter(pkg, ident string) string {
	// TODO
	return ident
}

func main() {
	fmt.Println(trimStutter("http", "HTTPClient"))
	fmt.Println(trimStutter("ring", "NewRing"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// trimStutter suggests a name for ident that doesn't repeat pkg.
func trimStutter(pkg, ident string) string {
	if strings.EqualFold(ident, "New"+pkg) {
		return "New"
	}
	n := len(pkg)
	if len(ident) > n && strings.EqualFold(ident[:n], pkg) {
		if c := ident[n]; c >= 'A' && c <= 'Z' {
			return ident[n:]
		}
	}
	return ident
}

func main() {
	fmt.Println(trimStutter("http", "HTTPClient"))
	fmt.Println(trimStutter("ring", "NewRing"))
}`,
      hints: [
        "`strings.EqualFold(a, b)` compares strings ignoring case, so it handles both `Http` and `HTTP`.",
        "Check `len(ident) > len(pkg)` before slicing `ident[:len(pkg)]`; equal length means there is nothing left (`list.List`).",
        "Handle the constructor case first: `strings.EqualFold(ident, \"New\"+pkg)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestTrimStutter(t *testing.T) {
	tests := []struct{ pkg, ident, want string }{
		{"http", "HTTPClient", "Client"},
		{"http", "Client", "Client"},
		{"config", "ConfigLoader", "Loader"},
		{"config", "Configuration", "Configuration"},
		{"list", "List", "List"},
		{"ring", "NewRing", "New"},
		{"ring", "New", "New"},
		{"user", "UserID", "ID"},
		{"user", "Username", "Username"},
		{"json", "Decoder", "Decoder"},
	}
	for _, tt := range tests {
		if got := trimStutter(tt.pkg, tt.ident); got != tt.want {
			t.Errorf("trimStutter(%q, %q) = %q, want %q", tt.pkg, tt.ident, got, tt.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestTrimStutter` passes.',
    },
  ],
  summary: [
    'The package name prefixes every exported identifier at every call site, so name the pair.',
    'Package names are short, lower-case single words that say what the package provides.',
    'Don\'t stutter: http.Client, config.Loader, ring.New.',
    'util/common/helpers packages have no boundary and decay; split by meaning.',
    'Package name and import path differ (math/rand/v2 is rand); aliases are file-local, and variables can shadow packages.',
  ],
  furtherReading: [
    { title: 'Go blog: Package names', url: 'https://go.dev/blog/package-names', kind: 'blog' },
    { title: 'Effective Go: Package names', url: 'https://go.dev/doc/effective_go#package-names', kind: 'official' },
    { title: 'Go Code Review Comments: Package names', url: 'https://go.dev/wiki/CodeReviewComments#package-names', kind: 'official' },
    { title: 'Google Go Style Guide: Package names', url: 'https://google.github.io/styleguide/go/decisions#package-names', kind: 'official' },
  ],
  thinking: {
    model: 'A package name is a prefix glued onto every exported name at every call site, so you name the pair, not the identifier alone: `http.Client`, `json.Decoder`. A package you cannot name with one specific noun probably does not have one purpose yet.',
    questions: [
      'How does this name read at the call site, with the package prefix in front?',
      'What does this package provide, in one noun?',
      'Do the exported names repeat the package name?',
      'Does the package name match the last element of its import path?',
      'Will callers often want a local variable with this same name?',
    ],
    approach: [
      'Write a few call sites first and read them aloud.',
      'Name the package for what it provides: short, lower case, one word.',
      'Remove from each exported name any word the prefix already says.',
      'When something lands in a util package, move it to the package of the thing it works on.',
      'Use an import alias only for a real name clash or a name that differs from its path.',
    ],
    rulesOfThumb: [
      'If making the package\'s main type is its whole job, New is enough (ring.New, list.New).',
      'util, common, helpers and misc mean not designed yet; split by meaning, not by kind of code.',
      'Prefer names callers will not want for a local variable; when they do, the local shadows the package in that scope.',
    ],
    misconceptions: [
      {
        myth: 'The package name is the import path.',
        reality: 'The import path locates the package; the package clause names it. Importing math/rand/v2 gives you a package named rand.',
      },
      {
        myth: 'Longer, more descriptive package names are clearer.',
        reality: 'The name is repeated at every call site; a short, specific noun reads better and the exported identifier adds the detail.',
      },
    ],
    models: ['boundaries-and-contracts', 'explain-it-simply'],
  },
}
