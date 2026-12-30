import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const topStarter = `package main

import (
	"fmt"
)

// topWords returns the n most frequent words in text as "word=count",
// most frequent first, ties broken alphabetically. Words are runs of
// letters, compared case-insensitively (reported in lower case).
func topWords(text string, n int) []string {
	// TODO: use strings.FieldsFunc, unicode.IsLetter, strings.ToLower,
	// a map for counting, and slices.SortFunc with cmp.
	return nil
}

func main() {
	fmt.Println(topWords("The cat and the hat. THE end, and fin!", 3))
}`

const topSolution = `package main

import (
	"cmp"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

// topWords returns the n most frequent words in text as "word=count",
// most frequent first, ties broken alphabetically. Words are runs of
// letters, compared case-insensitively (reported in lower case).
func topWords(text string, n int) []string {
	counts := map[string]int{}
	for _, w := range strings.FieldsFunc(text, func(r rune) bool { return !unicode.IsLetter(r) }) {
		counts[strings.ToLower(w)]++
	}
	words := slices.Collect(maps.Keys(counts))
	slices.SortFunc(words, func(a, b string) int {
		return cmp.Or(cmp.Compare(counts[b], counts[a]), strings.Compare(a, b))
	})
	out := []string{}
	for _, w := range words[:min(n, len(words))] {
		out = append(out, w+"="+strconv.Itoa(counts[w]))
	}
	return out
}

func main() {
	fmt.Println(topWords("The cat and the hat. THE end, and fin!", 3))
}`

export const lesson: Lesson = {
  id: 'l3-stdlib-map',
  moduleId: 'l3-m04-stdlib-tour',
  title: 'A map of the standard library',
  minutes: 12,
  glossary: ['io-reader', 'io-writer', 'fs-fs', 'bufio', 'slog', 'strconv'],
  objectives: [
    'Name the major standard library package families and what each is for',
    'Reach for slices, maps, cmp, strings and strconv before writing helpers by hand',
    'See how small interfaces (io.Reader, io.Writer, fmt.Stringer) wire packages together',
    'Choose the right package when two look similar (math/rand vs crypto/rand, path vs path/filepath)',
  ],
  skills: ['fundamentals', 'backend'],
  intro: md(
    "Go ships with a large, carefully reviewed standard library: HTTP clients and servers, JSON, TLS, compression, templates, SQL interfaces, testing, profiling. It is covered by the Go 1 compatibility promise, so code written against it keeps compiling for years. In Go culture the default question is not \"which library?\" but \"which **standard** package?\", and a third-party dependency needs a reason.",
    "You don't need to memorize it. You need a **map**: the families, the handful of packages you use daily, and the interfaces that let them plug into each other. This lesson gives you that map; the next one shows how to read the docs for any package on it.",
  ),
  analogy: md(
    "The standard library is a well-organized hardware store. Aisles are package families (`encoding/…`, `net/…`, `crypto/…`). Most tools in it use the same few connectors (`io.Reader`, `io.Writer`), so a hose from one aisle fits a tap from another. You still walk in with a list, but knowing the aisles saves you from building a drill out of spare parts.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'io.Reader', methods: [{ sig: 'Read(p []byte) (n int, err error)' }] },
          { name: 'io.Writer', methods: [{ sig: 'Write(p []byte) (n int, err error)' }] },
          { name: 'fmt.Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'strings.Reader', methods: [{ sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' }] },
          { name: 'bytes.Buffer', methods: [
            { sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' },
            { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' },
            { sig: 'String() string', receiver: 'pointer' },
          ] },
          { name: 'os.File', methods: [
            { sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' },
            { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' },
          ] },
          { name: 'time.Duration', methods: [{ sig: 'String() string', receiver: 'value' }] },
        ],
      },
    },
    caption: md(
      "Real standard library types and the interfaces they satisfy (method sets as declared in Go 1.27). Because `*strings.Reader`, `*bytes.Buffer` and `*os.File` are all `io.Reader`s, `bufio.Scanner`, `json.NewDecoder`, `csv.NewReader` and `io.Copy` accept any of them. That is why the in-memory readers used in exercises behave like real files.",
    ),
  },
  internals: md(
    "### The families",
    "- **Text:** `fmt`, `strings`, `bytes`, `strconv`, `unicode`, `unicode/utf8`, `regexp`, `text/template`, `text/tabwriter`.\n- **Collections and ordering:** `slices`, `maps` (Go 1.21), `cmp` (Go 1.21), `iter` (Go 1.23), `sort`, `container/heap`, `container/list`.\n- **I/O and files:** `io`, `bufio`, `os`, `io/fs`, `path/filepath`, `embed`.\n- **Encodings:** `encoding/json` (and `encoding/json/v2`, new in Go 1.27), `encoding/csv`, `encoding/xml`, `encoding/base64`, `encoding/binary`, `encoding/hex`.\n- **Networking:** `net`, `net/http`, `net/url`, `net/netip`, `net/http/httptest`.\n- **Concurrency:** `sync`, `sync/atomic`, `context`, `time`.\n- **Errors and logging:** `errors`, `log`, `log/slog` (Go 1.21).\n- **Security:** `crypto/rand`, `crypto/sha256`, `crypto/tls`, `crypto/hmac`, and more; `uuid` is new in Go 1.27.\n- **Programs and data:** `flag`, `os/exec`, `os/signal`, `database/sql` (interfaces only; drivers are third-party), `html/template`.\n- **Testing and diagnostics:** `testing`, `testing/fstest`, `testing/synctest`, `runtime`, `runtime/debug`, `runtime/pprof`.",
    "Recorded with Go 1.27.5: `go list std` prints every standard package; filtering out `internal` and `vendor` paths leaves 180 importable packages. The largest families are `crypto` (29), `net` (16), `go` (14, the Go parser and type checker) and `encoding` (14).",
    "### What is guaranteed",
    "The [Go 1 compatibility promise](https://go.dev/doc/go1compat) covers the standard library's exported API: programs that compile today keep compiling, with narrow exceptions such as security fixes. Packages under `internal/` can't be imported, and `golang.org/x/...` modules (for example `x/text`, `x/sync`, `x/tools`) are maintained by the Go team but are **not** part of the standard library and have looser compatibility rules.",
    "### Small interfaces are the glue",
    "Most cross-package composition goes through a few one-method interfaces: `io.Reader`, `io.Writer`, `io.Closer`, `fmt.Stringer`, `error`, `sort.Interface`, `fs.FS`, `http.Handler`. Learn those and the rest of the library snaps together: `gzip.NewReader(resp.Body)`, `json.NewEncoder(w)`, `io.Copy(file, conn)`.",
  ),
  deepDive: md(
    "### Similar names, different jobs",
    "- `math/rand/v2` is fast, predictable pseudo-randomness for simulations and jitter. Anything secret (tokens, keys, nonces) must use `crypto/rand`; `rand.Text()` (Go 1.24) returns a ready-made random token.\n- `path` handles slash-separated paths (URLs, `fs.FS`, `embed`); `path/filepath` handles operating-system paths with the right separator.\n- `html/template` escapes output for HTML contexts; `text/template` does not, so never use it to render web pages.\n- `sort.Slice` takes a `less` func and is not generic; new code usually prefers `slices.Sort` / `slices.SortFunc` (Go 1.21), which are type-safe and typically faster.",
    "### Before adding a dependency",
    fence(`need                         try first
---------------------------  -----------------------------------
HTTP router with methods     net/http ServeMux (Go 1.22 patterns)
structured logging           log/slog
UUIDs                        uuid (Go 1.27)
sets, sorting, dedupe        maps, slices
retries with jitter          time + math/rand/v2
test assertions              testing + table-driven tests`, 'text'),
    "Third-party packages are fine when they earn their place (database drivers, gRPC, cloud SDKs). The point is to make it a decision, not a reflex.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"cmp"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"text/tabwriter"
)

const inventory = \`gopher plush, 12, 9.50
sticker pack, 140, 1.25
mug, 30, 7.00
t-shirt, 30, 15.00\`

type item struct {
	name  string
	qty   int
	price float64
}

func parse(line string) (item, error) {
	name, rest, ok := strings.Cut(line, ",")
	if !ok {
		return item{}, fmt.Errorf("no comma in %q", line)
	}
	qtyStr, priceStr, _ := strings.Cut(rest, ",")
	qty, err := strconv.Atoi(strings.TrimSpace(qtyStr))
	if err != nil {
		return item{}, err
	}
	price, err := strconv.ParseFloat(strings.TrimSpace(priceStr), 64)
	return item{name, qty, price}, err
}

func main() {
	var items []item
	sc := bufio.NewScanner(strings.NewReader(inventory))
	for sc.Scan() {
		it, err := parse(sc.Text())
		if err != nil {
			fmt.Println("skip:", err)
			continue
		}
		items = append(items, it)
	}
	if err := sc.Err(); err != nil {
		fmt.Println("read:", err)
		return
	}

	// Most stock first; ties broken by name.
	slices.SortFunc(items, func(a, b item) int {
		return cmp.Or(cmp.Compare(b.qty, a.qty), strings.Compare(a.name, b.name))
	})

	tw := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(tw, "ITEM\\tQTY\\tVALUE")
	for _, it := range items {
		fmt.Fprintf(tw, "%s\\t%d\\t%.2f\\n", it.name, it.qty, float64(it.qty)*it.price)
	}
	tw.Flush()
}`,
    expectedOutput: `ITEM          QTY  VALUE
sticker pack  140  175.00
mug           30   210.00
t-shirt       30   450.00
gopher plush  12   114.00`,
  },
  walkthrough: [
    { lines: [3, 12], text: "Eight standard packages and no dependencies: `bufio` and `strings` for input, `fmt` for formatting, `strconv` for numbers, `slices` and `cmp` for ordering, `text/tabwriter` and `os` for aligned output." },
    { lines: [25, 37], text: "`strings.Cut` (Go 1.18) splits at the first separator and reports whether it was found, replacing most `Index` + slicing code. `strconv.Atoi` and `ParseFloat` return errors rather than silently producing 0." },
    { lines: [39, 53], text: "`bufio.Scanner` reads lines from any `io.Reader`; here a `*strings.Reader`, in production a file or network body. Always check `sc.Err()` after the loop." },
    { lines: [55, 58], text: "`slices.SortFunc` takes a three-way comparison. `cmp.Compare(b.qty, a.qty)` sorts descending; `cmp.Or` returns the first non-zero result, so ties fall through to the name comparison: mug before t-shirt." },
    { lines: [60, 65], text: "`tabwriter` aligns tab-separated cells into columns (padding 2, spaces). `Flush` is required: the writer buffers until it knows each column's width." },
  ],
  mistakes: [
    {
      title: 'Using math/rand for secrets',
      wrong: `import "math/rand/v2"

token := fmt.Sprintf("%016x", rand.Uint64())`,
      right: `import "crypto/rand"

token := rand.Text() // Go 1.24+: at least 128 bits of randomness`,
      explanation: "`math/rand/v2` is not designed to be unpredictable to an attacker. Session tokens, API keys, password reset codes and nonces need `crypto/rand`. `go vet` won't catch this; it is a package-choice mistake.",
    },
    {
      title: 'Hand-rolling what slices and strings already do',
      wrong: `func contains(xs []string, s string) bool {
	for _, x := range xs {
		if x == s {
			return true
		}
	}
	return false
}

i := strings.Index(line, "=")
key, val := line[:i], line[i+1:] // panics if there is no "="`,
      right: `ok := slices.Contains(xs, s)

key, val, found := strings.Cut(line, "=")
if !found { /* handle it */ }`,
      explanation: "Each helper is small, but they accumulate, each with its own edge cases (here: `Index` returns -1 and the slice expression panics with `slice bounds out of range [:-1]`). The standard versions are tested, documented and recognizable to every Go reader.",
    },
    {
      title: 'Building file paths with path or string concatenation',
      wrong: `p := path.Join(dir, "config.json")
p2 := dir + "/" + name`,
      right: `p := filepath.Join(dir, "config.json")`,
      explanation: "`path` always uses `/` and is meant for URLs and `fs.FS` paths. For operating-system paths use `path/filepath`, which uses the OS separator (`\\` on Windows) and cleans the result.",
    },
    {
      title: 'Rendering HTML with text/template',
      wrong: `t := template.Must(template.New("p").Parse("<p>{{.}}</p>")) // text/template
t.Execute(w, userComment)`,
      right: `import "html/template"

t := template.Must(template.New("p").Parse("<p>{{.}}</p>"))
t.Execute(w, userComment) // <script> becomes &lt;script&gt;`,
      explanation: "The two packages share an API, so the wrong import compiles fine. Only `html/template` escapes values by context, which prevents cross-site scripting.",
    },
  ],
  bestPractices: [
    "Check the standard library first; add a dependency only for a clear gap, and write down why.",
    "Use `slices`, `maps` and `cmp` instead of hand-written loops for searching, sorting, cloning and comparing.",
    "Accept `io.Reader`/`io.Writer` in your own APIs so standard and test types plug in.",
    "Use `crypto/rand` for anything secret, `path/filepath` for OS paths, and `html/template` for HTML.",
    "Prefer the newest stdlib API when it exists (`slices.SortFunc` over `sort.Slice`, `strings.Cut` over `Index` + slicing).",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A few everyday helpers. What does this print?',
      code: `package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

func main() {
	fmt.Println(cmp.Or("", "default"))
	fmt.Println(slices.Index([]string{"a", "b", "c"}, "b"))
	fmt.Println(strings.Fields("  go   is  fun "))
	before, after, found := strings.Cut("k=v=w", "=")
	fmt.Println(before, after, found)
}`,
      answer: `default
1
[go is fun]
k v=w true`,
      explanation: "`cmp.Or` returns its first non-zero argument. `slices.Index` returns the position or -1. `strings.Fields` splits on runs of whitespace and drops empties. `strings.Cut` splits at the **first** separator only.",
    },
    {
      kind: 'findbug',
      prompt: 'This function issues password-reset tokens. Click the line that makes it insecure.',
      code: `package auth

import (
	"fmt"
	"math/rand/v2"
)

// ResetToken returns a token emailed to the user.
func ResetToken() string {
	return fmt.Sprintf("%016x%016x", rand.Uint64(), rand.Uint64())
}`,
      bugLines: [5, 10],
      explanation: "`math/rand/v2` is not a cryptographically secure source. Import `crypto/rand` and return `rand.Text()` (Go 1.24+), or fill a byte slice with `rand.Read`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `golang.org/x/text` is true?',
      options: [
        'It is part of the standard library and covered by the Go 1 promise',
        'It is maintained by the Go project but is a separate module you require in go.mod',
        'It is deprecated in favor of the strings package',
        'It is only available inside the Go source tree',
      ],
      answer: 1,
      explanation: "`golang.org/x/...` modules are maintained by the Go team but versioned separately and required like any dependency. They are not covered by the Go 1 compatibility promise the same way the standard library is.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can `bufio.NewScanner`, `json.NewDecoder` and `io.Copy` all read from a file, an HTTP body or a `strings.Reader`?',
      options: [
        'They each have overloads for every type',
        'They accept the io.Reader interface, which all of those types implement',
        'They use reflection to find a Read method at run time',
        'The standard library converts everything to []byte first',
      ],
      answer: 1,
      explanation: "They take an `io.Reader`. Any type with a `Read(p []byte) (int, error)` method satisfies it implicitly, which is how the whole library composes.",
    },
  ],
  exercises: [
    {
      id: 'l3-stdlib-map-ex1',
      title: 'Word frequencies with the standard library',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `topWords(text, n)` using only the standard library: `strings`, `unicode`, `maps`, `slices`, `cmp` and `strconv` cover everything.",
        "- A word is a run of letters (`unicode.IsLetter`); punctuation and spaces separate words.\n- Count case-insensitively and report words in lower case.\n- Return at most `n` entries formatted `word=count`, most frequent first, ties in alphabetical order. Return an empty (non-nil is fine) slice for empty input.",
        "For the sample, `main` prints `[the=3 and=2 cat=1]`.",
      ),
      starter: topStarter,
      solution: topSolution,
      hints: [
        "`strings.FieldsFunc(text, func(r rune) bool { return !unicode.IsLetter(r) })` splits into words.",
        "Collect the map keys with `slices.Collect(maps.Keys(counts))`, then sort them with `slices.SortFunc`.",
        "In the comparison, `cmp.Or(cmp.Compare(counts[b], counts[a]), strings.Compare(a, b))` gives count descending, then name ascending. Use the built-in `min(n, len(words))` to avoid slicing past the end.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestTopWords(t *testing.T) {
	tests := []struct {
		text string
		n    int
		want []string
	}{
		{"The cat and the hat. THE end, and fin!", 3, []string{"the=3", "and=2", "cat=1"}},
		{"b a b a c", 10, []string{"a=2", "b=2", "c=1"}},
		{"Go, go, GO!", 1, []string{"go=3"}},
		{"", 3, []string{}},
		{"x y z", 0, []string{}},
	}
	for _, tt := range tests {
		got := topWords(tt.text, tt.n)
		if len(got) == 0 && len(tt.want) == 0 {
			continue
		}
		if !slices.Equal(got, tt.want) {
			t.Errorf("topWords(%q, %d) = %v, want %v", tt.text, tt.n, got, tt.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestTopWords` passes.',
    },
  ],
  summary: [
    'The standard library is large, compatible across Go 1 releases, and the default choice before any dependency.',
    'Know the families: text, collections (slices, maps, cmp, iter), I/O, encodings, net, concurrency, errors/logging, crypto, testing.',
    'Small interfaces such as io.Reader, io.Writer and fmt.Stringer let packages compose freely.',
    'Watch the look-alikes: crypto/rand vs math/rand/v2, path/filepath vs path, html/template vs text/template.',
    'golang.org/x modules are Go-team maintained but are ordinary dependencies, not the standard library.',
  ],
  furtherReading: [
    { title: 'Standard library index', url: 'https://pkg.go.dev/std', kind: 'package' },
    { title: 'Go 1 and the Future of Go Programs (compatibility promise)', url: 'https://go.dev/doc/go1compat', kind: 'official' },
    { title: 'Package slices', url: 'https://pkg.go.dev/slices', kind: 'package' },
    { title: 'Package io', url: 'https://pkg.go.dev/io', kind: 'package' },
  ],
  thinking: {
    model: md(
      'The standard library is a set of parts with the same few plugs: `io.Reader`, `io.Writer`, `fs.FS`, `error`, `fmt.Stringer`, `context.Context`. Before writing code or adding a dependency, ask which aisle the job lives in and which plug connects it to what you already hold.',
    ),
    questions: [
      'Is this already in `slices`, `maps`, `strings`, `strconv` or `cmp`?',
      'Which interface does the data flow through: a Reader, a Writer, an `fs.FS`?',
      'Is there a look-alike that is wrong for this job (`math/rand` vs `crypto/rand`, `path` vs `path/filepath`, `text/template` vs `html/template`)?',
      'If I add a third-party module instead, what does it give me that is worth a dependency I must upgrade and audit?',
    ],
    approach: [
      'Name the job in a short phrase: "parse a duration", "gzip a response", "sort by two keys".',
      'Guess the family from the phrase: text, collections, I/O, encoding, net, crypto, testing.',
      'Run `go doc` on the guessed package and skim its index for the type or function.',
      'Check how it plugs in: which interfaces it accepts and returns, and whether it composes with what you already have.',
      'Only when the standard library comes up short, look for a dependency, and write down why.',
    ],
    rulesOfThumb: [
      'Anything secret (tokens, keys, nonces) comes from `crypto/rand`; anything a browser renders goes through `html/template`.',
      'Operating-system paths use `path/filepath`; slash-separated names (URLs, `embed`, `fs.FS`) use `path`.',
      'About to write a loop that searches, sorts, dedupes or compares a slice? Check `slices` first.',
      '`golang.org/x/...` modules are well maintained but are versioned dependencies outside the Go 1 compatibility promise; treat them like any other module.',
    ],
    misconceptions: [
      {
        myth: 'A serious Go service needs a web framework and a utility library.',
        reality: '`net/http` (with method and wildcard route patterns), `encoding/json`, `database/sql` and `log/slog` cover most services. A framework is a choice, not a requirement.',
      },
    ],
    models: ['simplest-thing-then-evolve', 'small-interfaces'],
  },
}
