import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3c.ts'

export const lesson: Lesson = {
  id: 'l3-strings-toolkit',
  moduleId: 'l3-m16-strings',
  title: 'The strings toolkit',
  minutes: 14,
  objectives: [
    'Search strings with Contains, HasPrefix, Index and Count, knowing that indexes are byte offsets',
    'Split text with Fields, Split, SplitN and Cut, and pick the right one for the input',
    'Use Cut, CutPrefix, CutSuffix and CutLast (Go 1.27) instead of Index arithmetic',
    'Trim correctly: TrimSpace and TrimPrefix versus the cutset-based Trim',
    'Iterate lazily with strings.Lines, SplitSeq and FieldsSeq (Go 1.24), and convert with strconv',
  ],
  skills: ['fundamentals', 'data-structures'],
  intro: md(
    "A Go `string` is an immutable sequence of bytes, usually UTF-8. Because it is immutable, every function in package `strings` takes strings and returns **new** strings (or substrings that share the original bytes); nothing edits text in place.",
    "The package is deliberately large and boring: dozens of small, well-tested functions that cover what other languages do with methods or regular expressions. Knowing them well is the fastest way to write clear parsing code. Reach for `regexp` only when these run out.",
    "Package `bytes` mirrors almost all of `strings` for `[]byte`, `unicode` classifies runes (`unicode.IsSpace`, `unicode.IsUpper`), and `strconv` converts between strings and numbers.",
  ),
  analogy: md(
    "Think of `strings` as a set of kitchen knives, each for one cut. `Cut` splits at the first separator, like slicing a baguette once. `Fields` chops at every run of whitespace, like dicing. `TrimSpace` trims the crusts. Using `regexp` for these is like using a food processor to slice one tomato: it works, but it's slower and harder to clean.",
  ),
  visual: {
    spec: { kind: 'utf8', props: { initial: 'héllo, 世界' } },
    caption: md(
      "Every index returned by `strings` (`Index`, `IndexRune`, `LastIndex`) is a **byte** offset, and slicing `s[i:j]` is by bytes. In `\"héllo, 世界\"`, `é` takes 2 bytes and each CJK character 3, so `strings.Index(s, \"l\")` is 3, not 2, and `len(s)` is 14 while there are 9 runes. Slicing at an offset returned by `Index` is always safe because it lands on a rune boundary; slicing at an arbitrary number might not be.",
    ),
  },
  internals: md(
    "### Guarantees you can rely on",
    "- Strings are immutable. A substring `s[i:j]`, and the results of `Cut`, `Fields` or `Split`, **share** the original bytes: no copy. That is fast, but a tiny substring keeps a huge original alive. Use `strings.Clone` (Go 1.20) when you keep a small piece of a large string.\n- Indexes are byte offsets; `-1` means not found.\n- `strings.Split(s, sep)` returns one piece per UTF-8 character when `sep` is empty, and `[]string{\"\"}` (length 1) when `s` is empty. `Fields` never returns empty strings.\n- `Trim(s, cutset)`, `TrimLeft` and `TrimRight` treat the second argument as a **set of characters**. `TrimPrefix` and `TrimSuffix` remove one exact string.",
    "### Cut and friends",
    "`strings.Cut(s, sep)` (Go 1.18) returns `before, after, found`. It replaced most `Index` + slicing code, which was a common source of off-by-one bugs. `CutPrefix` and `CutSuffix` (Go 1.20) return the remainder and whether the affix was present. **Go 1.27** adds `strings.CutLast` (and `bytes.CutLast`), which cuts around the **last** occurrence: ideal for file extensions or the last path element. (For `host:port`, use `net.SplitHostPort`, which also understands bracketed IPv6 addresses.)",
    "### Iterator helpers (Go 1.24)",
    "`strings.Lines(s)` yields each line **including** its trailing newline. `SplitSeq`, `SplitAfterSeq`, `FieldsSeq` and `FieldsFuncSeq` return an `iter.Seq[string]`: the same pieces as their slice-returning twins, but without allocating the slice. Use them with `for x := range` when you just want to loop.",
    "### gc implementation detail",
    "`strings.Index` dispatches to architecture-specific assembly (`internal/bytealg`) for short patterns and falls back to Rabin–Karp when a fast first-byte scan produces too many false matches. None of this is part of the API contract, but it explains why `strings` functions are usually faster than a hand-written loop.",
  ),
  deepDive: md(
    "### strconv: numbers and quoting",
    fence(`n, err := strconv.Atoi("42")             // int
i, err := strconv.ParseInt("-7f", 16, 64)  // -127, base 16, fits in int64
f, err := strconv.ParseFloat("2.5", 64)
b, err := strconv.ParseBool("true")
s := strconv.Itoa(42) + strconv.FormatInt(255, 2) // "4211111111"
q := strconv.Quote("tab\\there") // "tab\\there", quotes included`),
    "Parse errors are `*strconv.NumError` values like `strconv.Atoi: parsing \"4x\": invalid syntax`, and `errors.Is(err, strconv.ErrRange)` detects overflow.",
    "### Case-insensitive comparison",
    "`strings.EqualFold(a, b)` compares with Unicode case folding and allocates nothing. `strings.ToLower(a) == strings.ToLower(b)` allocates two strings and still mishandles some scripts. `strings.Title` is deprecated because it can't handle Unicode word boundaries; use `golang.org/x/text/cases` if you need title case.",
    "### Many replacements at once",
    "`strings.NewReplacer(\"<\", \"&lt;\", \">\", \"&gt;\")` builds a reusable, goroutine-safe replacer that applies all pairs in a single pass.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

func main() {
	line := "  GET /api/users?id=42 HTTP/1.1  "
	line = strings.TrimSpace(line)
	fmt.Println(strings.HasPrefix(line, "GET "), strings.Contains(line, "/api/"))

	fields := strings.Fields(line)
	fmt.Println(len(fields), fields[1])

	path, query, found := strings.Cut(fields[1], "?")
	fmt.Println(path, query, found)

	key, val, _ := strings.Cut(query, "=")
	id, err := strconv.Atoi(val)
	fmt.Println(key, id+1, err)

	dir, file, _ := strings.CutLast("/srv/www/index.html", "/")
	fmt.Println(dir, file)

	rest, ok := strings.CutPrefix("v1.27.5", "v")
	fmt.Println(rest, ok)

	fmt.Printf("%q\\n", strings.Split("a,b,,c", ","))
	fmt.Println(strings.ReplaceAll("go-go-go", "go", "Go"), strings.EqualFold("Gopher", "GOPHER"))

	for part := range strings.SplitSeq("red|green|blue", "|") {
		fmt.Print(strings.ToUpper(part[:1]), part[1:], " ")
	}
	fmt.Println()
}`,
    expectedOutput: `true true
3 /api/users?id=42
/api/users id=42 true
id 43 <nil>
/srv/www index.html
1.27.5 true
["a" "b" "" "c"]
Go-Go-Go true
Red Green Blue`,
  },
  walkthrough: [
    { lines: [10, 12], text: "`TrimSpace` removes leading and trailing Unicode whitespace and returns a substring of the original. `HasPrefix` and `Contains` are simple boolean searches." },
    { lines: [14, 15], text: "`Fields` splits around runs of whitespace and drops empty pieces, so repeated spaces don't produce `\"\"` entries: three fields." },
    { lines: [17, 18], text: "`Cut` splits at the **first** `?`. Its three results replace the classic `i := strings.Index(...); s[:i], s[i+1:]` dance and handle the not-found case (`found == false`, `before == s`)." },
    { lines: [20, 22], text: "Cut again on `=`, then `strconv.Atoi` converts the text to an `int`. Always check the error: `\"4x\"` would fail with `invalid syntax`." },
    { lines: [24, 25], text: "`CutLast` (new in Go 1.27) cuts around the **last** `/`, splitting a path into directory and file name." },
    { lines: [27, 28], text: "`CutPrefix` removes the prefix only if present and tells you whether it was." },
    { lines: [30, 31], text: "`Split` keeps empty pieces between adjacent separators (`\"\"` between the commas), unlike `Fields`. `ReplaceAll` replaces non-overlapping matches. `EqualFold` compares case-insensitively without allocating." },
    { lines: [33, 36], text: "`SplitSeq` (Go 1.24) yields each piece to a range-over-func loop without building a slice. `part[:1]` is safe here because the first rune is ASCII; in general, slice on rune boundaries." },
  ],
  mistakes: [
    {
      title: 'Using Trim when you mean TrimPrefix',
      wrong: `strings.TrimLeft("abcabcX", "abc") // "X": removes any of a, b, c
strings.Trim("https://go.dev/", "https://")  // "go.dev": also eats the trailing '/'`,
      right: `strings.TrimPrefix("abcabcX", "abc")     // "abcX": removes "abc" once
strings.TrimSuffix(strings.TrimPrefix(u, "https://"), "/")`,
      explanation: "The second argument of `Trim`, `TrimLeft` and `TrimRight` is a **cutset**: every leading/trailing character that appears anywhere in it is removed. It compiles and often looks right on the first test input. Use `TrimPrefix`/`TrimSuffix` (or `CutPrefix`) to remove an exact string.",
    },
    {
      title: 'Indexing and slicing with Index arithmetic',
      wrong: `i := strings.Index(s, "=")
key, val := s[:i], s[i+1:] // panics when there is no "="`,
      right: `key, val, ok := strings.Cut(s, "=")
if !ok {
	return fmt.Errorf("missing '=' in %q", s)
}`,
      explanation: md(
        "When the separator is absent, `Index` returns `-1`, and slicing with it is a run-time panic:",
        fence(`panic: runtime error: slice bounds out of range [:-1]`, 'text'),
        "`Cut` makes the not-found case explicit.",
      ),
    },
    {
      title: 'Expecting Split on empty input to return nothing',
      wrong: `parts := strings.Split("", ",")
fmt.Println(len(parts)) // 1, not 0: [""]`,
      right: `parts := strings.FieldsFunc(s, func(r rune) bool { return r == ',' })
// or: if s == "" { parts = nil } else { parts = strings.Split(s, ",") }`,
      explanation: "`Split` always returns at least one element when `sep` is non-empty, so an empty CSV field list becomes one empty string. Handle empty input explicitly, or use `Fields`/`FieldsFunc`, which drop empty pieces.",
    },
    {
      title: 'Treating Index results as character positions',
      wrong: `s := "héllo"
i := strings.Index(s, "l")
fmt.Println(i) // 3, not 2
r := []rune(s)[i] // 'l'? No: the rune at position 3 is the second 'l'`,
      right: `i := strings.Index(s, "l")
fmt.Println(s[i:]) // "llo": byte offsets are for slicing s itself`,
      explanation: "`é` is two bytes in UTF-8, so every byte offset after it is shifted. Use offsets only to slice the same string; count runes with `utf8.RuneCountInString` when you need character positions.",
    },
  ],
  bestPractices: [
    "Prefer `Cut`, `CutPrefix`, `CutSuffix` and `CutLast` over `Index` plus slicing.",
    "Use `Fields` for whitespace-separated input and `Split` only when empty fields are meaningful.",
    "Loop with `strings.Lines`, `SplitSeq` or `FieldsSeq` when you don't need the slice.",
    "Compare case-insensitively with `EqualFold`; convert numbers with `strconv` and check the error.",
    "Try the `strings` functions first; reach for `regexp` only for genuine patterns.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Trim versus TrimPrefix, and splitting edge cases. What is printed?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	fmt.Printf("%q\\n", strings.TrimLeft("abcabcX", "abc"))
	fmt.Printf("%q\\n", strings.TrimPrefix("abcabcX", "abc"))
	fmt.Printf("%q\\n", strings.Split("", ","))
	fmt.Printf("%q\\n", strings.Fields("  a  b "))
	fmt.Printf("%q\\n", strings.SplitN("k=v=w", "=", 2))
}`,
      answer: `"X"
"abcX"
[""]
["a" "b"]
["k" "v=w"]`,
      explanation: "`TrimLeft` removes any leading `a`, `b` or `c`; `TrimPrefix` removes the string `abc` once. Splitting an empty string gives one empty element. `Fields` drops empty pieces. `SplitN` with `n = 2` stops after the first separator.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `strings.Lines("one\\ntwo")` yield?',
      options: [
        '`"one"` and `"two"`',
        '`"one\\n"` and `"two"`',
        '`"one\\n"`, `"two"` and `""`',
        'A `[]string` with two elements',
      ],
      answer: 1,
      explanation: "`Lines` (Go 1.24) returns an `iter.Seq[string]` whose lines **include** their newline; the last line has none here because the input doesn't end with one. Trim with `strings.TrimSuffix(l, \"\\n\")` if needed.",
    },
    {
      kind: 'mcq',
      prompt: 'You need the extension of `"archive.tar.gz"` as `"gz"`. Which call is the most direct?',
      options: [
        '`strings.Cut(name, ".")`',
        '`strings.CutLast(name, ".")`',
        '`strings.Split(name, ".")[1]`',
        '`strings.TrimLeft(name, "archive.tar.")`',
      ],
      answer: 1,
      explanation: "`CutLast` (Go 1.27) cuts around the last `.`, returning `\"archive.tar\"`, `\"gz\"`, `true`. `Cut` uses the first dot. `TrimLeft` with a cutset would also eat letters of the extension that happen to be in the set.",
    },
    {
      kind: 'findbug',
      prompt: 'This parser crashes on some lines from the config file. Click the line that panics.',
      code: `func parse(line string) (string, string) {
	line = strings.TrimSpace(line)
	i := strings.Index(line, "=")
	key := strings.TrimSpace(line[:i])
	val := strings.TrimSpace(line[i+1:])
	return key, val
}`,
      bugLines: [4],
      explanation: "For a line without `=`, `i` is `-1` and `line[:-1]` panics with `slice bounds out of range [:-1]`. Use `key, val, ok := strings.Cut(line, \"=\")` and handle `!ok`.",
    },
  ],
  exercises: [
    {
      id: 'l3-strings-toolkit-ex1',
      title: 'Parse a key=value config',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `ParseConfig(s string) (map[string]string, error)` for a tiny config format:",
        "- One `key = value` entry per line; spaces around the key and value are ignored.\n- Blank lines and lines whose first non-space character is `#` are skipped.\n- The value may itself contain `=` (only the first `=` separates).\n- A non-blank, non-comment line without `=` is an error that mentions the 1-based line number, e.g. `line 3: missing '='`.",
        "Use `strings.Lines`, `strings.TrimSpace` and `strings.Cut`.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// ParseConfig parses "key = value" lines, skipping blanks and # comments.
func ParseConfig(s string) (map[string]string, error) {
	cfg := map[string]string{}
	n := 0
	for line := range strings.Lines(s) {
		n++
		// TODO: trim, skip blanks and comments, cut on "=", store
		_ = line
	}
	return cfg, nil
}

func main() {
	cfg, err := ParseConfig("# demo\\nport = 8080\\n\\ndsn = user=app host=db\\n")
	fmt.Println(cfg, err)
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// ParseConfig parses "key = value" lines, skipping blanks and # comments.
func ParseConfig(s string) (map[string]string, error) {
	cfg := map[string]string{}
	n := 0
	for line := range strings.Lines(s) {
		n++
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, val, ok := strings.Cut(line, "=")
		if !ok {
			return nil, fmt.Errorf("line %d: missing '='", n)
		}
		cfg[strings.TrimSpace(key)] = strings.TrimSpace(val)
	}
	return cfg, nil
}

func main() {
	cfg, err := ParseConfig("# demo\\nport = 8080\\n\\ndsn = user=app host=db\\n")
	fmt.Println(cfg, err)
}`,
      hints: [
        "`strings.TrimSpace` also removes the trailing `\\n` that `strings.Lines` keeps.",
        "After trimming, skip the line if it is empty or `strings.HasPrefix(line, \"#\")`.",
        "`strings.Cut(line, \"=\")` splits at the first `=` only, so values may contain more `=`. Trim both halves.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"strings"
	"testing"
)

func TestParseConfig(t *testing.T) {
	in := "# demo config\\n  port = 8080\\n\\n\\thost=localhost  \\n   # indented comment\\ndsn = user=app host=db\\nempty =\\n"
	got, err := ParseConfig(in)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := map[string]string{"port": "8080", "host": "localhost", "dsn": "user=app host=db", "empty": ""}
	if !maps.Equal(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}

	if _, err := ParseConfig("a = 1\\n\\nbroken line\\n"); err == nil || !strings.Contains(err.Error(), "line 3") {
		t.Fatalf("want an error mentioning line 3, got %v", err)
	}

	got, err = ParseConfig("last = no newline")
	if err != nil || got["last"] != "no newline" {
		t.Fatalf("final line without newline: got %q, %v", got, err)
	}
}`,
      },
      expectedOutputDescription: '`TestParseConfig` passes, including the error case and a final line without a newline.',
    },
    {
      id: 'l3-strings-toolkit-ex2',
      title: 'Split a file name with CutLast',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `SplitExt(name string) (base, ext string)` using `strings.CutLast` (Go 1.27):",
        "- `\"archive.tar.gz\"` → `\"archive.tar\"`, `\"gz\"`\n- `\"README\"` (no dot) → `\"README\"`, `\"\"`\n- `\".bashrc\"` (a hidden file: the only dot is the first character) → `\".bashrc\"`, `\"\"`",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// SplitExt splits name into base and extension (without the dot).
func SplitExt(name string) (base, ext string) {
	// TODO: use strings.CutLast
	_ = strings.CutLast
	return name, ""
}

func main() {
	fmt.Println(SplitExt("archive.tar.gz"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// SplitExt splits name into base and extension (without the dot).
func SplitExt(name string) (base, ext string) {
	before, after, found := strings.CutLast(name, ".")
	if !found || before == "" {
		return name, ""
	}
	return before, after
}

func main() {
	fmt.Println(SplitExt("archive.tar.gz"))
}`,
      hints: [
        "`strings.CutLast(name, \".\")` returns `before, after, found`.",
        "If no dot was found, return `name, \"\"`.",
        "A hidden file like `.bashrc` gives `before == \"\"`; treat that as \"no extension\" too.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestSplitExt(t *testing.T) {
	cases := []struct{ in, base, ext string }{
		{"archive.tar.gz", "archive.tar", "gz"},
		{"main.go", "main", "go"},
		{"README", "README", ""},
		{".bashrc", ".bashrc", ""},
		{"notes.", "notes", ""},
	}
	for _, c := range cases {
		b, e := SplitExt(c.in)
		if b != c.base || e != c.ext {
			t.Errorf("SplitExt(%q) = %q, %q; want %q, %q", c.in, b, e, c.base, c.ext)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestSplitExt` passes.',
    },
  ],
  summary: [
    'strings functions never modify their input; substrings share the original bytes.',
    'Indexes are byte offsets; slice only at offsets the package returns.',
    'Cut, CutPrefix, CutSuffix and CutLast (Go 1.27) replace error-prone Index arithmetic.',
    'Trim/TrimLeft/TrimRight take a cutset; TrimPrefix/TrimSuffix remove an exact string.',
    'Fields drops empty pieces, Split keeps them; Lines/SplitSeq/FieldsSeq (Go 1.24) iterate without a slice.',
    'bytes mirrors strings for []byte; strconv converts to and from numbers.',
  ],
  furtherReading: [
    { title: 'Package strings', url: 'https://pkg.go.dev/strings', kind: 'package' },
    { title: 'Package strconv', url: 'https://pkg.go.dev/strconv', kind: 'package' },
    { title: 'Go blog: Strings, bytes, runes and characters in Go', url: 'https://go.dev/blog/strings', kind: 'blog' },
    { title: 'Go 1.27 release notes (strings.CutLast)', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  glossary: ['string', 'utf-8', 'rune', 'byte', 'strconv', 're2', 'iterator'],
  thinking: {
    model:
      'A Go string is an immutable run of **bytes**, usually UTF-8, and every function in `strings` speaks in byte offsets. Pick the function that states your intent (`Cut`, `TrimPrefix`, `Fields`) and you rarely need to touch an index yourself.',
    questions: [
      'Am I splitting on a single separator once (`Cut`) or into many pieces (`Split`, `Fields`)?',
      'Should empty pieces be kept (`Split`) or dropped (`Fields`)?',
      'Am I removing an exact prefix (`TrimPrefix`) or a set of characters (`Trim`)?',
      'Could the input contain multi-byte characters, so byte offsets and character counts differ?',
      'Do I need a slice of pieces, or can I iterate lazily over a large input?',
    ],
    approach: [
      'Say in words what you want ("text before the first `=`") and find the function whose name says that.',
      'Prefer `Cut`-family functions to `Index` plus slicing; they also tell you whether the separator was found.',
      'Normalise first (`TrimSpace`, case folding with `EqualFold`) and then match.',
      'Convert numeric pieces with `strconv` and wrap its errors with the input that failed.',
      'Test with empty input, missing separators, repeated separators and non-ASCII text.',
    ],
    rulesOfThumb: [
      '`Trim(s, "abc")` removes any of a, b and c from both ends; if you meant the exact string, use `TrimPrefix`/`TrimSuffix`.',
      'Slice a string only at offsets that a `strings` function returned.',
      '`Split("", ",")` returns one empty element, not zero; check for empty input first.',
      'For `[]byte`, the `bytes` package has the same functions; do not convert back and forth in a loop.',
    ],
    misconceptions: [
      {
        myth: '`len(s)` and `Index` count characters.',
        reality: 'They count bytes. `"é"` is two bytes in UTF-8; use `utf8.RuneCountInString` or range over the string for characters.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
