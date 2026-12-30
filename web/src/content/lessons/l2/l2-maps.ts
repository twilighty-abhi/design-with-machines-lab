import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-maps',
  moduleId: 'l2-m06-maps',
  title: 'Maps',
  minutes: 25,
  glossary: ['map', 'comparable', 'comma-ok', 'zero-value', 'make', 'swiss-table'],
  objectives: [
    'Create maps with literals and make, and read, write and delete entries',
    'Use the comma-ok form to tell a missing key from a zero value',
    'Explain why writing to a nil map panics and why iteration order is random',
    'Understand that a map value refers to shared data (reference semantics)',
    'Use the maps and slices packages to iterate deterministically',
  ],
  skills: ['data-structures'],
  intro: md(
    "A map is Go's built-in hash table: `map[K]V` associates keys of a *comparable* type `K` with values of type `V`, with average O(1) lookup, insert and delete. Caches, indexes, counters, sets and dedup all start here.",
    "Go builds maps into the language (rather than a library class) so they get literal syntax, `range` support and type checking without generics, which Go didn't have until 1.18. The design is deliberately small: no ordering, no default-value factories, no concurrency safety. Those are choices you make explicitly.",
  ),
  analogy: md(
    "A map is a coat check. You hand over a coat (value) and get a ticket (key). The attendant doesn't store coats in ticket order; they hang them wherever the ticket number hashes to. Asking for a ticket nobody issued gets you an empty hanger, not an error, which is why you sometimes need to ask \"was there actually a coat?\" (comma-ok).",
  ),
  visual: {
    spec: { kind: 'map', props: { initial: { alice: 31, bob: 27, carol: 35 } } },
    caption: md(
      "Insert, look up and delete keys and watch each key's hash pick where it is stored. Try a lookup for a missing key to see why `v, ok := m[k]` exists, and iterate a few times to see the order change. This is a **conceptual model** of hashing into groups, not the exact Swiss-table memory layout Go has used since 1.24.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Key types must be **comparable** (`==` defined): numbers, strings, pointers, channels, interfaces, and arrays/structs of comparable types. Slices, maps and functions cannot be keys.\n- Indexing a missing key yields the **zero value** of `V`; `v, ok := m[k]` also reports presence.\n- The zero value of a map type is `nil`. Reading, `len`, `delete` and `range` on a nil map are fine; **assigning to an entry panics**.\n- Iteration order is **not specified** and not guaranteed to be the same from one iteration to the next. Deleting entries during `range` is safe.\n- Map elements are not addressable: `&m[k]` and `m[k].field = x` are compile errors, because entries can move when the map grows.",
    "### gc implementation detail",
    "- A map value is a pointer to a runtime-managed table. Assigning a map or passing it to a function copies that pointer, so both names refer to the same entries (reference semantics), and `make` is what allocates the table.\n- The runtime deliberately **randomizes** iteration start points so programs cannot come to depend on an order.\n- Since **Go 1.24**, maps are implemented as **Swiss tables**: slots are grouped 8 at a time with a 64-bit control word holding 7 bits of each key's hash, so one comparison can rule out most slots of a group. Large maps are split into multiple tables of at most 1024 entries each, so growth happens incrementally, one table at a time.\n- Maps are **not safe for concurrent use**. The runtime detects some conflicting accesses and aborts with `fatal error: concurrent map writes`, which cannot be recovered.",
  ),
  deepDive: md(
    "### Deterministic output",
    "Since Go 1.12 `fmt` prints maps with keys in sorted order, so `fmt.Println(m)` is deterministic even though `range m` is not. For your own iteration, sort the keys. With Go 1.23 iterators that is one line:",
    fence(`for _, k := range slices.Sorted(maps.Keys(m)) {
	fmt.Println(k, m[k])
}`),
    "The `maps` package arrived in Go 1.21 (`Clone`, `Copy`, `Equal`, `DeleteFunc`, `EqualFunc`); `Keys`, `Values`, `All`, `Collect` and `Insert` returning/accepting iterators were added in Go 1.23. The `clear(m)` builtin (Go 1.21) deletes every entry.",
    "### Sets",
    "Go has no set type. Use `map[K]struct{}` (zero-byte values) or `map[K]bool` (reads nicely: `if seen[x]`).",
    "### Preallocation",
    "`make(map[K]V, n)` is a size *hint*: it lets the runtime allocate room for about n entries up front. It is not a limit, and `len` is still 0.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

func main() {
	ages := map[string]int{"alice": 31, "bob": 27}
	ages["carol"] = 35

	v, ok := ages["dave"]
	fmt.Println(v, ok)

	delete(ages, "bob")
	fmt.Println(len(ages))

	alias := ages
	alias["alice"] = 32
	fmt.Println(ages["alice"])

	for _, name := range slices.Sorted(maps.Keys(ages)) {
		fmt.Println(name, ages[name])
	}

	counts := make(map[rune]int)
	for _, r := range "hello" {
		counts[r]++
	}
	fmt.Println(counts['l'], counts['z'])
	fmt.Println(ages)
}`,
    expectedOutput: `0 false
2
32
alice 32
carol 35
2 0
map[alice:32 carol:35]`,
  },
  walkthrough: [
    { lines: [10, 11], text: "A map literal creates and fills the map; `ages[\"carol\"] = 35` inserts a new key (or would overwrite an existing one)." },
    { lines: [13, 14], text: "`\"dave\"` is missing, so `v` is the zero value 0 and `ok` is false. Without `ok` you couldn't tell \"dave is 0\" from \"no dave\"." },
    { lines: [16, 17], text: "`delete` removes `\"bob\"`. Deleting a missing key is a no-op, never an error." },
    { lines: [19, 21], text: "`alias := ages` copies the map *reference*, not the entries. A write through `alias` is visible through `ages`. Use `maps.Clone` when you need an independent copy." },
    { lines: [23, 25], text: "Ranging over `ages` directly would visit keys in a random order. `maps.Keys` yields the keys (an iterator), `slices.Sorted` collects and sorts them, so output is deterministic." },
    { lines: [27, 31], text: "Counting idiom: `counts[r]++` works on a missing key because the read yields 0 first. `make` is required here; a `var counts map[rune]int` would be nil and the first `++` would panic." },
    { lines: [32, 32], text: "`fmt` prints maps sorted by key, which is handy for debugging and tests." },
  ],
  mistakes: [
    {
      title: 'Writing to a nil map',
      wrong: `var m map[string]int
fmt.Println(m["x"], len(m)) // reads are fine: 0 0
m["x"] = 1`,
      right: `m := make(map[string]int) // or map[string]int{}
m["x"] = 1`,
      explanation: md(
        "A nil map has no table to put entries in. Reads behave like an empty map, but the first write panics:",
        fence(`panic: assignment to entry in nil map`, 'text'),
        "This often hides in struct fields: a `map` field in a zero-value struct is nil until you `make` it, typically in a constructor.",
      ),
    },
    {
      title: 'Modifying a struct field inside a map',
      wrong: `type P struct{ X int }

m := map[string]P{"a": {1}}
m["a"].X = 2`,
      right: `p := m["a"] // copy out
p.X = 2
m["a"] = p // store back
// or use map[string]*P`,
      explanation: md(
        "Map elements are not addressable (they can move when the map grows), so you cannot assign to a field of one in place:",
        fence(`./main.go:7:2: cannot assign to struct field m["a"].X in map`, 'text'),
        "Likewise `&m[\"a\"]` fails with `invalid operation: cannot take address of m[\"a\"] (map index expression of type int)` for a `map[string]int`.",
      ),
    },
    {
      title: 'Relying on iteration order',
      wrong: `m := map[string]int{"a": 1, "b": 2, "c": 3, "d": 4}
for k := range m {
	fmt.Print(k)
}`,
      right: `for _, k := range slices.Sorted(maps.Keys(m)) {
	fmt.Print(k)
}`,
      explanation: "Running the wrong version three times in a row printed `abcd`, `abcd`, then `cdab`. The order is unspecified by the spec and randomized by the runtime, so tests that pass today fail tomorrow. Sort keys whenever order matters.",
    },
    {
      title: 'Writing to a map from several goroutines',
      wrong: `m := map[int]int{}
for i := 0; i < 8; i++ {
	go func() {
		for j := 0; j < 100000; j++ {
			m[j] = i // unsynchronized writes
		}
	}()
}`,
      right: `var mu sync.Mutex
// ... inside each goroutine:
mu.Lock()
m[j] = i
mu.Unlock()`,
      explanation: md(
        "Built-in maps are not goroutine-safe. When the runtime catches concurrent writes it kills the process with an unrecoverable error (exact goroutine numbers vary):",
        fence(`fatal error: concurrent map writes`, 'text'),
        "Protect the map with a `sync.Mutex`/`sync.RWMutex` (covered in the concurrency level), or use `sync.Map` for its specific use cases.",
      ),
    },
  ],
  bestPractices: [
    "Use `v, ok := m[k]` whenever the zero value is a legitimate value; rely on the zero value only when it means \"absent\" naturally (counters, sets).",
    "Initialize map fields in constructors with `make`; never write into a map you didn't create or receive initialized.",
    "Sort keys (`slices.Sorted(maps.Keys(m))`) for any output, test or hash that must be deterministic.",
    "Pass a size hint to `make(map[K]V, n)` when you know roughly how many entries you'll insert.",
    "Use `maps.Clone` to copy, `maps.Equal` to compare and `clear(m)` to empty; don't hand-roll them.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Missing keys return zero values, and `append` works on a nil slice. What is printed?',
      code: `package main

import "fmt"

func main() {
	m := map[string][]int{}
	m["a"] = append(m["a"], 1)
	m["a"] = append(m["a"], 2)
	v, ok := m["b"]
	fmt.Println(len(m), m["a"], v == nil, ok)
	delete(m, "zzz")
	fmt.Println(len(m))
}`,
      answer: `1 [1 2] true false
1`,
      explanation: "`m[\"a\"]` starts as a nil slice, append creates it, then appends again. Reading `\"b\"` doesn't insert anything: `v` is a nil `[]int`, `ok` false, and `len(m)` stays 1. Deleting a missing key does nothing.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the language specification say about the order of `for k, v := range m`?',
      options: [
        'Keys are visited in insertion order',
        'Keys are visited in sorted order',
        'The order is not specified and may differ between iterations',
        'The order is fixed for a given map but differs between maps',
      ],
      answer: 2,
      explanation: "The spec leaves it unspecified and says it need not be the same from one iteration to the next; the gc runtime randomizes it on purpose. (`fmt` printing is sorted, but that's `fmt`, not `range`.)",
    },
    {
      kind: 'findbug',
      prompt: 'This dedup loop panics on the first new word. Click a line that is to blame.',
      code: `func main() {
	var seen map[string]bool
	for _, w := range []string{"a", "b", "a"} {
		if seen[w] {
			continue
		}
		seen[w] = true
	}
}`,
      bugLines: [2, 7],
      explanation: "`var seen map[string]bool` declares a nil map. The read `seen[w]` is fine (false), but `seen[w] = true` panics with `assignment to entry in nil map`. Declare it with `seen := make(map[string]bool)`.",
    },
    {
      kind: 'mcq',
      prompt: '`func addKey(m map[string]int) { m["x"] = 1 }` is called with a non-nil map `cfg`. Afterwards, does `cfg` contain "x"?',
      options: [
        'Yes: the map value passed is a reference to the same table',
        'No: Go passes everything by value, so the function changed a copy of the entries',
        'Only if the function returns the map and the caller assigns it',
        'It does not compile; maps must be passed as *map[string]int',
      ],
      answer: 0,
      explanation: "The map value (a pointer to the runtime table) is copied, but the copy points at the same table, so insertions are visible to the caller. (Contrast with slices, where `append` changes length and you must return the result.)",
    },
  ],
  exercises: [
    {
      id: 'l2-maps-ex1',
      title: 'Word frequency',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `WordCount(text string) map[string]int` that counts words case-insensitively. Words are separated by any whitespace (use `strings.Fields`), and `\"Go\"` and `\"go\"` count as the same word.",
        "`WordCount(\"go is fun go GO\")` → `map[fun:1 go:3 is:1]`. An empty string must return an empty, **non-nil** map, so callers can write to it safely.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// WordCount returns how often each lower-cased word occurs in text.
func WordCount(text string) map[string]int {
	// TODO: make the map, then count strings.ToLower(word) for each field.
	_ = strings.Fields
	return nil
}

func main() {
	fmt.Println(WordCount("go is fun go GO"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// WordCount returns how often each lower-cased word occurs in text.
func WordCount(text string) map[string]int {
	counts := make(map[string]int)
	for _, w := range strings.Fields(text) {
		counts[strings.ToLower(w)]++
	}
	return counts
}

func main() {
	fmt.Println(WordCount("go is fun go GO"))
}`,
      hints: [
        "Start with `counts := make(map[string]int)`; returning this even when there are no words satisfies the non-nil requirement.",
        "`strings.Fields(text)` splits on any run of whitespace and returns a `[]string`.",
        "`counts[strings.ToLower(w)]++` works for new keys because a missing key reads as 0.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"testing"
)

func TestWordCount(t *testing.T) {
	got := WordCount("go is fun go GO")
	want := map[string]int{"go": 3, "is": 1, "fun": 1}
	if !maps.Equal(got, want) {
		t.Fatalf("WordCount = %v, want %v", got, want)
	}
	got = WordCount("  a\\tb\\nA  ")
	if !maps.Equal(got, map[string]int{"a": 2, "b": 1}) {
		t.Fatalf("whitespace handling: got %v", got)
	}
	empty := WordCount("")
	if empty == nil || len(empty) != 0 {
		t.Fatalf("WordCount(\\"\\") = %#v, want empty non-nil map", empty)
	}
	empty["ok"] = 1 // must not panic
}`,
      },
      expectedOutputDescription: '`TestWordCount` passes.',
    },
  ],
  summary: [
    'map[K]V is a built-in hash table; K must be comparable.',
    'Missing keys read as the zero value; use v, ok := m[k] to check presence.',
    'A nil map reads like an empty one but panics on write; create maps with make or a literal.',
    'Map values refer to shared data: copies of a map variable see the same entries.',
    'Iteration order is unspecified and randomized; sort keys when order matters.',
    'Since Go 1.24 maps are Swiss tables internally, an implementation detail that does not change semantics.',
  ],
  furtherReading: [
    { title: 'Go maps in action', url: 'https://go.dev/blog/maps', kind: 'blog' },
    { title: 'Faster Go maps with Swiss Tables', url: 'https://go.dev/blog/swisstable', kind: 'blog' },
    { title: 'Language spec: Map types', url: 'https://go.dev/ref/spec#Map_types', kind: 'spec' },
    { title: 'Package maps', url: 'https://pkg.go.dev/maps', kind: 'package' },
    { title: 'Effective Go: Maps', url: 'https://go.dev/doc/effective_go#maps', kind: 'official' },
  ],
  thinking: {
    model: 'A map variable is a handle to one shared hash table: copying the variable copies the handle, not the table. Treat every read as a question, "is it there, and what is it?", because a missing key quietly answers with the zero value.',
    questions: [
      'Has this map been created (`make` or a literal), or is it nil?',
      'Does a zero value mean "missing", or could it be a real stored value (use `v, ok`)?',
      'Who else holds this map, and can they modify it?',
      'Can several goroutines touch it at the same time?',
      'Does the output depend on iteration order?',
    ],
    approach: [
      'Create the map before the first write.',
      'Use `v, ok := m[k]` whenever absence and zero mean different things.',
      'To change a struct value, read it, modify the copy, and store it back, or store pointers.',
      'Sort the keys (`slices.Sorted(maps.Keys(m))`) when you need stable output.',
      'Guard concurrent access with a mutex or use `sync.Map` for its narrow use cases.',
    ],
    rulesOfThumb: [
      'Concurrent writes, or a write during reads, can crash the program with a fatal error; protect shared maps.',
      'A map key must be comparable; use a struct or array of comparable fields for composite keys.',
      'Pre-size with `make(map[K]V, n)` when you know the size; it saves rehashing.',
      'Maps do not shrink when you delete entries; rebuild a map that was huge once and is small now.',
    ],
    misconceptions: [
      {
        myth: 'Map iteration order is insertion order, or at least stable between runs.',
        reality: 'Order is unspecified and deliberately randomised; sort keys when order matters.',
      },
    ],
    models: ['where-is-the-state', 'zero-value-useful'],
  },
}
