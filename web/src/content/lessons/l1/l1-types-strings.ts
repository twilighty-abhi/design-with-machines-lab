import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-types-strings',
  moduleId: 'l1-m5-types',
  title: 'Strings, bytes and runes',
  minutes: 16,
  glossary: ['string', 'byte', 'rune', 'utf-8', 'strings-builder', 'conversion', 'basic-types', 'len-and-cap'],
  objectives: [
    'Describe a Go string as an immutable sequence of bytes, conventionally UTF-8',
    'Distinguish byte (uint8) from rune (int32) and know both are aliases',
    'Predict len(s), s[i] and for-range results on non-ASCII text',
    'Convert between string, []byte and []rune and know which conversions copy',
    'Build strings efficiently and avoid the string(int) trap',
  ],
  skills: ['fundamentals'],
  intro: `A Go \`string\` is an **immutable sequence of bytes**. Nothing more: the type doesn't know about characters or encodings. By convention — and because Go source files are UTF-8 — string literals hold **UTF-8** text, and the standard library assumes UTF-8 everywhere.

Two helper types name the two views of text:
- \`byte\` — an alias for \`uint8\`: one raw byte.
- \`rune\` — an alias for \`int32\`: one Unicode code point (what most people mean by "character"). A rune literal is written \`'é'\`.

**Why this design?** Bytes are what files, sockets and hashes deal in, so a string is cheap to pass, compare and slice. UTF-8 is ASCII-compatible and self-synchronizing, so most text code just works on bytes, and you decode to runes only when you need characters. The **problem it solves** is the UTF-16 mess of Java/JavaScript (surrogate pairs) and the bytes-vs-text split of Python 2: in Go there's one string type, and you choose the view.

The catch: \`len(s)\` counts **bytes**, \`s[i]\` yields a **byte**, and only \`for range\` decodes **runes**. "héllo" has 5 characters but \`len\` is 6.`,
  analogy: `A string is like a **sealed train of boxcars** (bytes). Some passengers (runes) fit in one car — ASCII letters. Others — "é" needs two cars, "世" three, an emoji four. \`len\` counts cars, not passengers. Indexing \`s[i]\` opens one car, which might hold only part of a passenger. \`for range\` walks passenger by passenger and tells you which car each one boarded at. And the train is sealed: to change it, you build a new train.`,
  visual: {
    spec: { kind: 'utf8', props: { initial: 'héllo, 世界' } },
    caption: 'Each rune is shown with its UTF-8 bytes underneath. Compare `len(s)` (bytes) with the rune count, and step through `s[i]` (one byte at a time) versus `for i, r := range s` (one rune at a time, `i` jumps by the rune\'s byte width). Type your own text — try an emoji. This is the exact encoding Go uses.',
  },
  internals: `### What the spec guarantees
- Strings are **immutable**: \`s[i] = 'x'\` does not compile. \`len(s)\` is the number of bytes and is a compile-time constant for constant strings.
- \`s[i]\` is the i-th **byte** (type \`byte\`); \`s[lo:hi]\` is a substring by **byte** offsets.
- \`for i, r := range s\` decodes UTF-8: \`i\` is the byte offset of each rune, \`r\` the rune. An invalid byte yields \`U+FFFD\` (the replacement character) and advances by one byte.
- \`[]byte(s)\` and \`[]rune(s)\` produce new slices; \`string(b)\` produces a new string. Semantically these always **copy**, because strings are immutable and slices are mutable.
- Converting an integer to string, \`string(rune(65))\`, gives the UTF-8 encoding of that code point ("A"), *not* the decimal digits.

### gc implementation detail
A string value is a two-word header: a **pointer to the bytes and a length** (16 bytes on 64-bit). Assigning or passing a string copies only the header, never the bytes. Slicing \`s[2:5]\` creates a new header pointing *into the same bytes* — cheap, but a small substring keeps the whole original alive for the GC (use \`strings.Clone\` to detach it). The compiler avoids some copies when it can prove safety, e.g. \`m[string(b)]\` map lookups and \`string(b) == "x"\` comparisons don't allocate.`,
  deepDive: `### Text is more than runes
A rune is a code point, not necessarily a user-visible character. "é" can be one rune (U+00E9) or two (\`e\` + combining U+0301) — they look identical but compare unequal and have different \`len\`. Flags and many emoji are sequences of several runes. Handling *grapheme clusters* or normalization needs \`golang.org/x/text\` (see the Go blog post on normalization). For most backend work — IDs, JSON, logs — byte-level operations from \`strings\` and \`bytes\` are correct because UTF-8 never lets one rune's bytes appear inside another's.

### Building strings
\`s += x\` in a loop copies the whole string each time (O(n²)). Use \`strings.Builder\` (amortized growth, no final copy) or \`strings.Join\`.`,
  example: {
    code: `package main

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

func main() {
	s := "héllo, 世界"
	fmt.Println(len(s), utf8.RuneCountInString(s))
	fmt.Println(s[0], s[1], s[2])
	fmt.Printf("%q %q\\n", s[:5], s[1:3])

	for i, r := range "hé世" {
		fmt.Printf("%d:%c(%U) ", i, r, r)
	}
	fmt.Println()

	b := []byte("hi")
	b[0] = 'H'
	fmt.Println(string(b))

	r := []rune(s)
	fmt.Println(len(r), string(r[7:]))

	var sb strings.Builder
	for i := 0; i < 3; i++ {
		sb.WriteString("go")
		sb.WriteByte('!')
	}
	fmt.Println(sb.String())
}
`,
    runnable: true,
    expectedOutput: `14 9
104 195 169
"héll" "é"
0:h(U+0068) 1:é(U+00E9) 3:世(U+4E16)
Hi
9 世界
go!go!go!`,
  },
  walkthrough: [
    { lines: [10, 11], text: '"héllo, 世界" is 9 runes but 14 bytes: é is 2 bytes, each CJK character 3. `len` counts bytes; `utf8.RuneCountInString` decodes and counts runes.' },
    { lines: [12, 12], text: '`s[i]` is a `byte`, printed as a number. `s[0]` is 104 (\'h\'); `s[1]` and `s[2]` are 195 and 169 — the two bytes of é (0xC3 0xA9). Neither alone is a character.' },
    { lines: [13, 13], text: 'Slicing uses byte offsets. `s[:5]` is "héll" (1+2+1+1 bytes). `s[1:3]` happens to be exactly é. A slice that cut é in half would produce invalid UTF-8.' },
    { lines: [15, 18], text: '`for range` over a string decodes one rune per iteration. The index jumps 0 → 1 → 3 because é occupies bytes 1–2. `%U` shows the code point.' },
    { lines: [20, 22], text: 'Strings are immutable, so to edit bytes convert to `[]byte` (this copies), modify, and convert back (copies again).' },
    { lines: [24, 25], text: '`[]rune(s)` decodes into one `int32` per code point, so indexing by character works: `r[7:]` is "世界". It costs a copy and 4 bytes per rune.' },
    { lines: [27, 32], text: '`strings.Builder` appends into a growing buffer and `String()` returns the result without another copy. Use it instead of `+=` in loops.' },
  ],
  mistakes: [
    {
      title: 'Assuming len(s) counts characters',
      wrong: `name := "José"
fmt.Println(len(name)) // 5, not 4`,
      right: `name := "José"
fmt.Println(utf8.RuneCountInString(name)) // 4`,
      explanation: '`len` is the byte length. That\'s what you want for buffer sizes and protocol limits; for "number of characters" count runes (and know that even runes aren\'t always user-perceived characters).',
    },
    {
      title: 'Trying to modify a string in place',
      wrong: `s := "hello"
s[0] = 'H'`,
      right: `s := "hello"
b := []byte(s)
b[0] = 'H'
s = string(b) // or: s = "H" + s[1:]`,
      explanation: 'Compile error: `cannot assign to s[0] (neither addressable nor a map index expression)`. Strings are immutable so they can be shared safely between goroutines and used as map keys. Build a new string instead.',
    },
    {
      title: 'string(n) to format a number',
      wrong: `n := 65
fmt.Println(string(n)) // prints "A"`,
      right: `n := 65
fmt.Println(strconv.Itoa(n)) // prints "65"`,
      explanation: 'Converting an integer to `string` yields the UTF-8 encoding of that code point, not decimal digits. `go vet` (stringintconv check) flags it: `conversion from int to string yields a string of one rune, not a string of digits`. Use `strconv.Itoa` / `fmt.Sprint` for digits, or `string(rune(n))` if you really want the character.',
    },
    {
      title: 'Reversing or truncating by bytes',
      wrong: `func firstN(s string, n int) string {
	return s[:n] // may cut a multi-byte rune in half
}`,
      right: `func firstN(s string, n int) string {
	r := []rune(s)
	if n > len(r) {
		n = len(r)
	}
	return string(r[:n])
}`,
      explanation: 'Byte operations on non-ASCII text can split a rune, producing invalid UTF-8 (shown as `\\xc3` or "�"). When the operation is about characters, work with runes.',
    },
  ],
  bestPractices: [
    'Treat strings as UTF-8 bytes; use `strings` and `bytes` functions, which are UTF-8 safe for searching, splitting and trimming.',
    'Use `for range` when you need runes; index `s[i]` only when you mean bytes (ASCII parsing, protocols).',
    'Build strings with `strings.Builder` or `strings.Join`, not `+=` in a loop.',
    'Use `strconv`/`fmt` to turn numbers into digits; never `string(n)`.',
    'Validate untrusted input with `utf8.ValidString` when correctness depends on valid UTF-8.',
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	s := "añb"
	fmt.Println(len(s))
	for i, r := range s {
		fmt.Print(i, string(r), " ")
	}
	fmt.Println()
}
`,
      answer: `4
0a 1ñ 3b`,
      explanation: '"ñ" is 2 bytes in UTF-8, so `len` is 4. Ranging yields byte offsets 0, 1 and 3. `fmt.Print` adds spaces only between operands when neither is a string, so `i` and `string(r)` are printed adjacent.',
    },
    {
      kind: 'mcq',
      prompt: 'What are `byte` and `rune`?',
      options: [
        'New defined types with their own methods',
        'Aliases: `byte` is `uint8`, `rune` is `int32`',
        '`byte` is an alias for `int8`, `rune` for `uint32`',
        'Special character types that only work with strings',
      ],
      answer: 1,
      explanation: 'Both are type aliases — identical to `uint8` and `int32`. You can assign a `byte` to a `uint8` variable without conversion. The names just document intent.',
    },
    {
      kind: 'findbug',
      prompt: 'This function should return the first character of a name, but it garbles "Émile". Click the buggy line.',
      code: `package main

import "fmt"

func initial(name string) string {
	if name == "" {
		return ""
	}
	return string(name[0])
}

func main() {
	fmt.Println(initial("Émile"))
}
`,
      bugLines: [9],
      explanation: '`name[0]` is the first *byte* (0xC3), and `string(byte)` encodes it as the code point U+00C3 "Ã". Decode the first rune instead: `r, _ := utf8.DecodeRuneInString(name)` or `for _, r := range name { return string(r) }`.',
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `b := []byte(s)` is correct?',
      options: [
        '`b` shares memory with `s`, so modifying `b` changes `s`',
        'It copies the bytes; changing `b` never affects `s`',
        'It decodes runes into `b`',
        'It fails to compile unless `s` is ASCII',
      ],
      answer: 1,
      explanation: 'Semantically the conversion always copies — otherwise mutating `b` would break string immutability. (The compiler may elide the copy only when it can prove nobody can observe the difference.)',
    },
  ],
  exercises: [
    {
      id: 'l1-types-strings-ex1',
      title: 'Reverse a string correctly',
      kind: 'complete',
      difficulty: 'easy',
      prompt: 'Implement `Reverse(s string) string` so that it reverses **characters (runes)**, not bytes. `Reverse("héllo")` must be `"olléh"` and `Reverse("Go 世界")` must be `"界世 oG"`.',
      starter: `package main

import "fmt"

// Reverse returns s with its runes in reverse order.
func Reverse(s string) string {
	// TODO
	return s
}

func main() {
	fmt.Println(Reverse("héllo"))
	fmt.Println(Reverse("Go 世界"))
}
`,
      solution: `package main

import "fmt"

// Reverse returns s with its runes in reverse order.
func Reverse(s string) string {
	r := []rune(s)
	for i, j := 0, len(r)-1; i < j; i, j = i+1, j-1 {
		r[i], r[j] = r[j], r[i]
	}
	return string(r)
}

func main() {
	fmt.Println(Reverse("héllo"))
	fmt.Println(Reverse("Go 世界"))
}
`,
      hints: [
        'Reversing bytes would scramble multi-byte runes. Convert to a slice of runes first.',
        '`r := []rune(s)` gives you one element per code point.',
        'Swap from both ends: `for i, j := 0, len(r)-1; i < j; i, j = i+1, j-1 { r[i], r[j] = r[j], r[i] }`, then `string(r)`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestReverse(t *testing.T) {
	cases := []struct{ in, want string }{
		{"", ""},
		{"a", "a"},
		{"abc", "cba"},
		{"héllo", "olléh"},
		{"Go 世界", "界世 oG"},
		{"🚀x", "x🚀"},
	}
	for _, c := range cases {
		if got := Reverse(c.in); got != c.want {
			t.Errorf("Reverse(%q) = %q; want %q", c.in, got, c.want)
		}
	}
}
`,
      },
    },
    {
      id: 'l1-types-strings-ex2',
      title: 'Fix the truncation bug',
      kind: 'debug',
      difficulty: 'easy',
      prompt: '`Truncate(s, n)` should return at most the first `n` **characters** of `s`. It works for ASCII but breaks on "héllo" and panics when `n` is larger than the string. Fix it.',
      starter: `package main

import "fmt"

// Truncate returns at most the first n runes of s.
func Truncate(s string, n int) string {
	return s[:n]
}

func main() {
	fmt.Printf("%q\\n", Truncate("héllo", 2))
	fmt.Printf("%q\\n", Truncate("hi", 5))
}
`,
      solution: `package main

import "fmt"

// Truncate returns at most the first n runes of s.
func Truncate(s string, n int) string {
	r := []rune(s)
	if n >= len(r) {
		return s
	}
	return string(r[:n])
}

func main() {
	fmt.Printf("%q\\n", Truncate("héllo", 2))
	fmt.Printf("%q\\n", Truncate("hi", 5))
}
`,
      hints: [
        '`s[:n]` slices by bytes: `"héllo"[:2]` is "h" plus half of é.',
        'Convert to `[]rune` so `n` counts characters.',
        'Guard the case where `n` is at least the rune count — return `s` unchanged.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestTruncate(t *testing.T) {
	cases := []struct {
		s    string
		n    int
		want string
	}{
		{"hello", 3, "hel"},
		{"héllo", 2, "hé"},
		{"世界", 1, "世"},
		{"hi", 5, "hi"},
		{"", 0, ""},
		{"abc", 0, ""},
	}
	for _, c := range cases {
		if got := Truncate(c.s, c.n); got != c.want {
			t.Errorf("Truncate(%q, %d) = %q; want %q", c.s, c.n, got, c.want)
		}
	}
}
`,
      },
    },
  ],
  summary: [
    'A string is an immutable sequence of bytes, conventionally UTF-8.',
    '`byte` = `uint8` and `rune` = `int32` are aliases: one raw byte vs one code point.',
    '`len(s)` and `s[i]` work in bytes; `for range` decodes runes and yields byte offsets.',
    'Conversions to/from `[]byte` and `[]rune` copy; substrings share the underlying bytes (gc detail).',
    '`string(65)` is "A" (vet warns); use `strconv.Itoa` for digits and `strings.Builder` to build strings.',
  ],
  furtherReading: [
    { title: 'Strings, bytes, runes and characters in Go', url: 'https://go.dev/blog/strings', kind: 'blog', note: 'Rob Pike\'s canonical explanation.' },
    { title: 'Go spec: String types', url: 'https://go.dev/ref/spec#String_types', kind: 'spec' },
    { title: 'Package unicode/utf8', url: 'https://pkg.go.dev/unicode/utf8', kind: 'package' },
    { title: 'Package strings', url: 'https://pkg.go.dev/strings', kind: 'package' },
    { title: 'Go by Example: Strings and Runes', url: 'https://gobyexample.com/strings-and-runes', kind: 'tutorial' },
  ],
  thinking: {
    model: 'A string is a read-only row of bytes; "characters" are an interpretation you lay on top by decoding UTF-8. Every string question becomes: am I counting bytes, code points, or what a person sees as one character?',
    questions: [
      'Do I need bytes (I/O, hashing), runes (code points) or user-visible characters?',
      'Is the input guaranteed to be UTF-8, or could it be arbitrary bytes?',
      'Will indexing or slicing here cut a multi-byte character in half?',
      'Does this conversion (`[]byte`, `[]rune`) copy, and is it in a hot loop?',
    ],
    approach: [
      'Write the string out as bytes for one non-ASCII example, such as "é" being two bytes.',
      'Use `len`, `s[i]` and slicing only when you mean bytes.',
      'Use `for range` or `utf8` functions when you mean code points.',
      'Build strings in loops with `strings.Builder`, and format numbers with `strconv`, never `string(n)`.',
    ],
    rulesOfThumb: [
      'Test text code with non-ASCII input (accents, CJK, emoji) every time.',
      'Truncate on rune boundaries for display, and on grapheme boundaries if users see the result.',
      'Use `strings.Builder` when concatenating in a loop; `+` is fine for a few pieces.',
    ],
    misconceptions: [
      {
        myth: '`len(s)` counts characters.',
        reality: 'It counts bytes; use `utf8.RuneCountInString` for code points.',
      },
      {
        myth: 'A rune is always what a user sees as one character.',
        reality: 'Some visible characters (flags, accented letters, emoji with modifiers) are several runes.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
