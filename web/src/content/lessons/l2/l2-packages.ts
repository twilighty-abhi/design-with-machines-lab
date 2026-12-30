import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-packages',
  moduleId: 'l2-m14-packages',
  title: 'Packages and imports',
  minutes: 14,
  glossary: ['package', 'import-path', 'exported-identifier', 'module-path', 'package-main'],
  objectives: [
    'Explain that a package is one directory of .go files sharing a package clause',
    'Distinguish an import path (where the package lives) from a package name (what you type in code)',
    'Use import aliases to resolve name clashes, and know when blank and dot imports are appropriate',
    'Know that imports are scoped per file, while package-level names are shared by every file in the package',
    'Choose good package names',
  ],
  skills: ['fundamentals'],
  intro: md(
    "A **package** is Go's unit of compilation, namespacing and encapsulation. Physically it's a directory: every `.go` file in that directory (ignoring `_test.go` files with an external test package) starts with the same `package name` clause, and together they form one package. There is no per-file module system and no header files.",
    "You use another package by **importing its path** (`\"net/url\"`, `\"github.com/google/uuid\"`) and then referring to its exported names through the **package name**: `url.Parse`, `uuid.New`. The path tells the go command where to find the code; the name is the identifier the package declares in its `package` clause. They usually match the path's last element, but not always: the package at `math/rand/v2` is named `rand`.",
  ),
  analogy: md(
    "A package is a **department** in a company: one office (directory), many staff (files), one department name on the door. The import path is the department's **street address**, which you need to find it; the package name is what you call it in conversation (\"ask Billing\"). If two departments in different buildings are both called \"Billing\", you give one a nickname for the meeting: that's an import alias.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "`go build` works package by package. Each imported package is parsed, type-checked and compiled once into an object file with **export data** (the description of its exported API), cached in the build cache, and then the linker combines all packages into one binary. Because a package is compiled as a unit, everything in one directory must agree on its package name, and the compiler only needs an imported package's export data, not its source, to compile your code.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Every source file begins with a **package clause** `package name`. Files sharing the same package name **and directory** (as the go command arranges it) form one package.\n- An **import declaration** makes the imported package's exported identifiers available through a qualified identifier `name.Ident`. The scope of an imported package name is the **file block**: each file must import what it uses.\n- Package-level declarations (types, funcs, vars, consts) are in the **package block**: visible in every file of the package without importing anything.\n- Importing a package and not using it is a compile error, as is declaring the same name twice in a file's scope.\n- `import alias \"path\"` binds a different name. `import _ \"path\"` imports only for side effects (its initialization runs). `import . \"path\"` puts its exported names directly into the file block.\n- How import paths map to packages is implementation-defined in the spec.",
    "### go command / gc implementation detail",
    "With modules, an import path is the **module path** plus the directory inside the module: in module `example.com/shop`, the directory `cart/` is imported as `example.com/shop/cart`. Standard library paths (`fmt`, `net/http`) have no dot in the first element. The go command compiles each package once per build configuration and caches the result (`go env GOCACHE`), so unchanged dependencies aren't recompiled.",
    "Go requires every import to be used, because unused imports slow compilation and grow binaries, and the language designers preferred a compile error to a pile of dead dependencies in large codebases (see the FAQ).",
  ),
  deepDive: md(
    "### A multi-package layout (static: the sandbox runs single files)",
    fence(`shop/
├── go.mod          module example.com/shop
├── main.go         package main
└── cart/
    ├── cart.go     package cart
    └── total.go    package cart`, 'text'),
    fence(`// cart/cart.go
package cart

type Cart struct {
	items []Item
}

// cart/total.go
package cart

// Total can use Cart and items directly: same package, different file.
func (c *Cart) Total() int { ... }

// main.go
package main

import (
	"fmt"

	"example.com/shop/cart"
)

func main() {
	var c cart.Cart
	fmt.Println(c.Total())
}`),
    "### Blank imports in practice",
    "A blank import runs a package's initialization to **register** something: `import _ \"image/png\"` registers the PNG decoder with `image.Decode`; database drivers register themselves with `database/sql` the same way; `import _ \"time/tzdata\"` embeds the time zone database. Put a comment next to each one saying why it is there.",
    "### Naming packages",
    "Short, lower-case, single-word nouns: `bytes`, `url`, `cart`. No underscores or mixedCaps. Avoid `util`, `common`, `helpers`: they say nothing about the contents. Names are read together with their members, so avoid stutter: `cart.Cart` is acceptable for the main type, but `cart.CartTotal` should just be `cart.Total`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	crand "crypto/rand"
	"fmt"
	"math/rand/v2"
	"net/url"
	"strings"
)

func main() {
	r := rand.New(rand.NewPCG(1, 2))
	fmt.Println(r.IntN(100), r.IntN(100), r.IntN(100))

	key := make([]byte, 16)
	n, err := crand.Read(key)
	fmt.Println(n, err)

	u, err := url.Parse("https://go.dev/doc/?lang=go")
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Println(u.Host, u.Query().Get("lang"))

	fmt.Println(strings.Repeat("ab", 3))
}`,
    expectedOutput: `76 61 78
16 <nil>
go.dev go
ababab`,
  },
  walkthrough: [
    { lines: [3, 9], text: "Five imports. `crypto/rand` and `math/rand/v2` both declare `package rand`, so one needs an alias: `crand`. `gofmt` keeps the block sorted by **path**, not by alias." },
    { lines: [12, 13], text: "`math/rand/v2` is used as `rand`, its package name, not `v2`. With a fixed seed, the PCG generator is deterministic: `76 61 78` every run." },
    { lines: [15, 17], text: "The aliased crypto package: `crand.Read` fills the slice with secure random bytes (16, no error). The bytes themselves differ every run, so we only print the count." },
    { lines: [19, 24], text: "`net/url` is imported by its full path and used by its last element, `url`. The package name is also why you shouldn't name a local variable `url`: it would shadow the package." },
    { lines: [26, 26], text: "Every import is used. Delete this line and the program no longer compiles (`\"strings\" imported and not used`)." },
  ],
  mistakes: [
    {
      title: 'Two imports with the same package name',
      wrong: `import (
	"crypto/rand"
	"math/rand/v2"
)`,
      right: `import (
	crand "crypto/rand"
	"math/rand/v2"
)`,
      explanation: md(
        "Both packages are named `rand`, and a file can only bind a name once:",
        fence(`./main.go:6:2: rand redeclared in this block
	./main.go:4:2: other declaration of rand`, 'text'),
        "Alias one of them, conventionally the one you use less.",
      ),
    },
    {
      title: 'Using the last path element instead of the package name',
      wrong: `import "math/rand/v2"

n := v2.IntN(3)`,
      right: `import "math/rand/v2"

n := rand.IntN(3)`,
      explanation: md(
        "The identifier comes from the `package` clause, not the path. For major-version paths (`/v2`) the name is the element before:",
        fence(`./main.go:11:14: undefined: v2`, 'text'),
        "If you're unsure, check the package's documentation page or `go doc`.",
      ),
    },
    {
      title: 'Leaving an unused import',
      wrong: `import (
	"fmt"
	"os"
)

func main() { fmt.Println("hi") }`,
      right: `import "fmt"

func main() { fmt.Println("hi") }`,
      explanation: md(
        "Unused imports are compile errors, not warnings:",
        fence(`./main.go:7:2: "os" imported and not used`, 'text'),
        "Tools like `goimports` (and most editors) add and remove imports automatically. If you need one only for its side effects, use a blank import.",
      ),
    },
    {
      title: 'Two package names in one directory',
      wrong: `// shop/a.go
package cart

// shop/b.go
package shop`,
      right: `// shop/cart/a.go
package cart

// shop/b.go
package shop`,
      explanation: md(
        "One directory is one package. The go command refuses to build it:",
        fence(`found packages cart (a.go) and shop (b.go) in /home/you/shop`, 'text'),
        "Move each package into its own directory. (The one exception: `foo_test` external test packages in `_test.go` files.)",
      ),
    },
  ],
  bestPractices: [
    "Name packages with short, lower-case nouns that describe what they provide; avoid `util`, `common` and `misc`.",
    "Make the package name match the last element of its import path (ignoring a `/vN` suffix).",
    "Alias imports only to resolve conflicts or awkward names; don't rename for taste.",
    "Comment every blank import with the side effect it is for; avoid dot imports outside tests of tightly coupled packages.",
    "Let `gofmt`/`goimports` manage the import block: standard library first, then a blank line, then other modules.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A file contains `import "github.com/google/uuid"`. Assuming the package follows convention, how do you call its `New` function?',
      options: ['`github.com/google/uuid.New()`', '`uuid.New()`', '`google.uuid.New()`', '`New()`'],
      answer: 1,
      explanation: "You refer to an imported package by its package name, which by convention is the last element of the import path.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `import _ "image/png"` do?',
      options: [
        'Nothing; the import is ignored',
        'Imports png but hides its exported names, so only its initialization runs (registering the PNG decoder with package image)',
        'Imports all of png\'s names into the file block',
        'Imports png lazily the first time it is used',
      ],
      answer: 1,
      explanation: "A blank import is for side effects: the package's variables and `init` functions run, and `image/png` registers its format so `image.Decode` can read PNGs.",
    },
    {
      kind: 'findbug',
      prompt: 'This file does not compile. Click the offending line.',
      code: `package main

import (
	"fmt"
	"strings"
	"strconv"
)

func main() {
	fmt.Println(strings.ToUpper("go"))
}`,
      bugLines: [6],
      explanation: "`strconv` is imported but never used: `\"strconv\" imported and not used`. Remove it (or use it).",
    },
    {
      kind: 'mcq',
      prompt: '`cart/cart.go` imports `"sort"`. `cart/total.go`, in the same package, also wants to call `sort.Ints`. What must `total.go` do?',
      options: [
        'Nothing: imports are shared across the package',
        'Import `"sort"` itself: import names are scoped to the file',
        'Use `cart.sort.Ints`',
        'Move the call into cart.go',
      ],
      answer: 1,
      explanation: "Package-level declarations are shared by all files in a package, but imports live in the **file block**. Each file imports what it uses.",
    },
  ],
  exercises: [
    {
      id: 'l2-packages-ex1',
      title: 'Two packages named rand',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "This file needs both random number packages:",
        "- `Token()` returns 16 bytes from **`crypto/rand`**, hex-encoded (32 characters). It must be unpredictable, so it must not use `math/rand/v2`.\n- `Roll(r *rand.Rand)` returns a die roll from 1 to 6 using a **`math/rand/v2`** generator, so tests can seed it.",
        "It doesn't compile. Fix the imports (and only what follows from that) so both functions work.",
      ),
      starter: `package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"math/rand/v2"
)

// Token returns 16 random bytes from crypto/rand, hex-encoded.
func Token() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// Roll returns a die roll from 1 to 6 using r.
func Roll(r *rand.Rand) int {
	return r.IntN(6) + 1
}

func main() {
	r := rand.New(rand.NewPCG(1, 2))
	fmt.Println(len(Token()), Roll(r))
}`,
      solution: `package main

import (
	crand "crypto/rand"
	"encoding/hex"
	"fmt"
	"math/rand/v2"
)

// Token returns 16 random bytes from crypto/rand, hex-encoded.
func Token() string {
	b := make([]byte, 16)
	crand.Read(b)
	return hex.EncodeToString(b)
}

// Roll returns a die roll from 1 to 6 using r.
func Roll(r *rand.Rand) int {
	return r.IntN(6) + 1
}

func main() {
	r := rand.New(rand.NewPCG(1, 2))
	fmt.Println(len(Token()), Roll(r))
}`,
      hints: [
        "Read the first error: `rand redeclared in this block`. Both import paths declare `package rand`.",
        "Give `crypto/rand` an alias, for example `crand \"crypto/rand\"`.",
        "Then update the one call that should use crypto randomness: `crand.Read(b)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math/rand/v2"
	"testing"
)

func TestToken(t *testing.T) {
	a, b := Token(), Token()
	if len(a) != 32 {
		t.Fatalf("len(Token()) = %d, want 32 hex characters", len(a))
	}
	if a == b {
		t.Fatalf("two tokens were equal (%q); Token must use crypto/rand", a)
	}
}

func TestRoll(t *testing.T) {
	r := rand.New(rand.NewPCG(7, 7))
	seen := map[int]bool{}
	for range 600 {
		v := Roll(r)
		if v < 1 || v > 6 {
			t.Fatalf("Roll returned %d, want 1..6", v)
		}
		seen[v] = true
	}
	if len(seen) != 6 {
		t.Fatalf("600 rolls produced only %d distinct faces", len(seen))
	}
}`,
      },
      expectedOutputDescription: '`TestToken` and `TestRoll` pass.',
    },
  ],
  summary: [
    'A package is a directory of .go files that share one package clause; it is compiled as a unit.',
    'The import path locates a package; the package name (from its package clause) is what you type.',
    'Imports are scoped to a file; package-level names are shared by all files in the package.',
    'Unused imports and duplicate import names are compile errors; aliases fix clashes, blank imports run side effects.',
    'Good package names are short, lower-case nouns that read well with their members.',
  ],
  furtherReading: [
    { title: 'Language spec: Packages', url: 'https://go.dev/ref/spec#Packages', kind: 'spec' },
    { title: 'Language spec: Import declarations', url: 'https://go.dev/ref/spec#Import_declarations', kind: 'spec' },
    { title: 'How to Write Go Code', url: 'https://go.dev/doc/code', kind: 'official' },
    { title: 'Go blog: Package names', url: 'https://go.dev/blog/package-names', kind: 'blog' },
    { title: 'Go FAQ: Can I stop these complaints about my unused variable/import?', url: 'https://go.dev/doc/faq#unused_variables_and_imports', kind: 'official' },
  ],
  thinking: {
    model:
      'A package is a directory that compiles into one namespace, and its name is a word the caller says every time: `url.Parse`, `http.Get`. Designing a package is choosing that word and deciding what reads well after the dot.',
    questions: [
      'Which directory is this, and does every file in it declare the same package name?',
      'Is the identifier I type the package name from its `package` clause, which may differ from the last path element?',
      'Do two imports in this file share a name and need an alias?',
      'Does this import exist only for side effects (a blank import), and is that intended?',
      'Does the package name read well in front of its members (`bytes.Buffer`, not `bytes.BytesBuffer`)?',
    ],
    approach: [
      'Find the directory: that is the package; the files in it share every package-level name.',
      'Read the `package` clause to know what name callers will use.',
      'In each file, import only what that file uses; resolve clashes with a short, clear alias.',
      'Name the package with a short lower-case noun describing what it provides, then drop any stutter from member names.',
    ],
    rulesOfThumb: [
      'Avoid catch-all names like `util`, `common` or `helpers`; they say nothing at the call site and grow forever.',
      'Keep the package name equal to the last path element unless you have a strong reason, such as a `/v2` suffix.',
      'Dot imports hurt readability; blank imports belong in `main` or tests, where side effects are visible.',
      'Organise packages by what they provide, not by kind of thing (avoid `models`, `controllers`).',
    ],
    misconceptions: [
      {
        myth: 'Imports are shared across the files of a package.',
        reality: 'Imports are per file. Package-level declarations are shared, but each file must import what it uses.',
      },
      {
        myth: 'The name you type is always the last element of the import path.',
        reality: 'It is the name in the package clause. They usually match, but not always.',
      },
    ],
    models: ['boundaries-and-contracts', 'explain-it-simply'],
  },
}
