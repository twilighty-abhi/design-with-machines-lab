import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'l2-maps-idioms',
  moduleId: 'l2-m06-maps',
  title: 'Map idioms: sets, counting and grouping',
  minutes: 14,
  glossary: ['map', 'comma-ok', 'zero-value', 'iterator', 'struct'],
  objectives: [
    'Build sets with `map[K]struct{}` or `map[K]bool` and choose between them',
    'Count with `m[k]++` and group with `m[k] = append(m[k], v)`, relying on zero values',
    'Iterate in a deterministic order with `slices.Sorted(maps.Keys(m))`',
    'Deduplicate while preserving order, and compute set intersections',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Go has no built-in set, multiset, or multimap type. It doesn't need them: a plain `map` plus the language's **zero values** covers all three in a line or two each.",
    "The trick is that reading a missing key returns the zero value of the value type. A missing counter reads as `0`, so `counts[w]++` just works. A missing group reads as a nil slice, and `append` accepts nil, so `groups[k] = append(groups[k], v)` just works. A missing set member reads as `false` (for `map[K]bool`), so `if seen[x]` just works.",
    "The other idiom you need constantly is **sorted iteration**, because map order is deliberately unspecified. Since Go 1.23 that is `slices.Sorted(maps.Keys(m))`.",
  ),
  analogy: md(
    "A map with zero values is a tally sheet where every possible name is already printed with a blank count next to it. You never need to \"add a row\" before making a tick mark: you just find the name and tick. Reading the sheet in a sensible order means copying the names out and alphabetizing them first.",
  ),
  visual: {
    spec: { kind: 'map', props: { initial: { go: 2, is: 2, fun: 1, and: 1, fast: 1 } } },
    caption: md(
      "These are the word counts from the example. Look up a word that is missing (say `slow`) and see that it yields the zero value 0, which is why `counts[w]++` needs no existence check. Iterate a few times: the order changes, which is why the example sorts the keys before printing. This is a **conceptual model** of hashing, not Go's exact Swiss-table layout.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Indexing a map with a missing key yields the zero value of the element type, without inserting anything.\n- `m[k]++` and `m[k] += x` are defined on map index expressions: read (zero if missing), compute, store.\n- `append` to a nil slice allocates as needed, so a missing group behaves like an empty one.\n- Iteration order over a map is unspecified.\n- `struct{}` has size zero; `map[K]struct{}` stores no data per value.",
    "### Library guarantees",
    "- `maps.Keys(m)` (Go 1.23) returns an **iterator** (`iter.Seq[K]`), not a slice. `slices.Sorted(seq)` collects an iterator into a new sorted slice; `slices.Collect(seq)` collects without sorting.\n- `maps.Clone`, `maps.Copy`, `maps.Equal` and `maps.DeleteFunc` arrived in Go 1.21.\n- `fmt` prints maps with sorted keys (since Go 1.12), so `fmt.Println(m)` output is deterministic.",
    "### gc implementation detail",
    "Swiss-table maps (Go 1.24+) store keys and values in slots; with `struct{}` values the value part takes no space, so `map[K]struct{}` is slightly smaller than `map[K]bool`. The difference is small; pick for readability.",
  ),
  deepDive: md(
    "### `map[K]bool` vs `map[K]struct{}`",
    "- `map[K]bool`: reads naturally (`if seen[x]`), but a stored `false` is ambiguous with \"absent\". Never store `false`; `delete` instead.\n- `map[K]struct{}`: unambiguous membership via comma-ok (`_, ok := set[x]`), zero bytes per value, and signals \"this is a set\" to readers. It's the common choice in libraries.",
    "### Inverting a map",
    fence(`byName := map[string]int{"ann": 1, "bob": 2}
byID := make(map[int]string, len(byName))
for name, id := range byName {
	byID[id] = name // assumes values are unique
}`),
    "### Collecting from iterators",
    "`maps.Collect(seq)` builds a map from an `iter.Seq2[K, V]`, and `maps.Insert(m, seq)` adds pairs to an existing one. `slices.Collect(maps.Values(m))` gives the values in unspecified order.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

func main() {
	words := strings.Fields("go is fun and go is fast")

	counts := map[string]int{}
	for _, w := range words {
		counts[w]++
	}
	for _, w := range slices.Sorted(maps.Keys(counts)) {
		fmt.Printf("%s=%d ", w, counts[w])
	}
	fmt.Println()

	seen := make(map[string]struct{})
	var unique []string
	for _, w := range words {
		if _, ok := seen[w]; ok {
			continue
		}
		seen[w] = struct{}{}
		unique = append(unique, w)
	}
	fmt.Println(unique, len(seen))

	byLen := map[int][]string{}
	for _, w := range unique {
		byLen[len(w)] = append(byLen[len(w)], w)
	}
	fmt.Println(byLen)

	a := map[string]bool{"go": true, "rust": true, "zig": true}
	b := map[string]bool{"go": true, "zig": true, "c": true}
	var both []string
	for k := range a {
		if b[k] {
			both = append(both, k)
		}
	}
	slices.Sort(both)
	fmt.Println(both)
}`,
    expectedOutput: `and=1 fast=1 fun=1 go=2 is=2
[go is fun and fast] 5
map[2:[go is] 3:[fun and] 4:[fast]]
[go zig]`,
  },
  walkthrough: [
    { lines: [13, 16], text: "Counting: a missing word reads as 0, so `counts[w]++` stores 1 the first time and increments afterwards. No existence check needed." },
    { lines: [17, 20], text: "`maps.Keys` yields the keys in random order; `slices.Sorted` collects them into a sorted slice, so the output is deterministic." },
    { lines: [22, 31], text: "Order-preserving dedupe: the set remembers what we've seen, the slice remembers the order of first appearance." },
    { lines: [33, 37], text: "Grouping: a missing group is a nil slice, and `append` to nil works. Printing the map is deterministic because `fmt` sorts map keys." },
    { lines: [39, 48], text: "Intersection with `map[K]bool` sets: range over one, test membership in the other (missing reads as `false`). The range order is random, so sort the result." },
  ],
  mistakes: [
    {
      title: 'Treating maps.Keys as a slice',
      wrong: `keys := maps.Keys(m)
sort.Strings(keys)`,
      right: `keys := slices.Sorted(maps.Keys(m))`,
      explanation: md(
        "Since Go 1.23, `maps.Keys` returns an iterator, not a slice:",
        fence(`./main.go:12:15: cannot use keys (variable of func type iter.Seq[string]) as []string value in argument to sort.Strings`, 'text'),
        "(The `golang.org/x/exp/maps.Keys` you may see in older code returned a slice; the standard library one does not.)",
      ),
    },
    {
      title: 'Using a struct{} set like a bool set',
      wrong: `seen := map[string]struct{}{}
if seen[w] { ... }`,
      right: `if _, ok := seen[w]; ok { ... }`,
      explanation: md(
        "The element type is `struct{}`, not `bool`:",
        fence(`./main.go:14:5: non-boolean condition in if statement`, 'text'),
        "Use comma-ok with `struct{}` sets, or switch to `map[string]bool` if you prefer `if seen[w]`.",
      ),
    },
    {
      title: 'Appending to a group without storing it back',
      wrong: `g := groups[k]
g = append(g, v) // the map still holds the old header`,
      right: `groups[k] = append(groups[k], v)`,
      explanation: "Map values are copies. Appending to the copied slice header changes nothing in the map (and for a new key, the map never gets an entry). Always assign the result of `append` back to `groups[k]`.",
    },
    {
      title: 'Checking before counting',
      wrong: `if _, ok := counts[w]; !ok {
	counts[w] = 0
}
counts[w]++`,
      right: `counts[w]++`,
      explanation: "Not a bug, just noise: the zero value already makes the first increment produce 1. Idiomatic Go leans on zero values instead of initialization code.",
    },
  ],
  bestPractices: [
    "Count with `m[k]++`, group with `m[k] = append(m[k], v)`; let zero values do the work.",
    "Use `map[K]struct{}` for sets in reusable code, `map[K]bool` when `if set[x]` reads better; never store `false`.",
    "For deterministic output, iterate `slices.Sorted(maps.Keys(m))`.",
    "Pair a set with a slice when you need both uniqueness and order.",
    "Pass a size hint to `make(map[K]V, n)` when you know roughly how many keys you'll add.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Group scores by grade. What does this print?',
      code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

func main() {
	scores := []int{91, 78, 85, 99, 72, 88}
	byGrade := map[string][]int{}
	for _, s := range scores {
		g := "C"
		if s >= 90 {
			g = "A"
		} else if s >= 80 {
			g = "B"
		}
		byGrade[g] = append(byGrade[g], s)
	}
	for _, g := range slices.Sorted(maps.Keys(byGrade)) {
		fmt.Println(g, byGrade[g], len(byGrade[g]))
	}
	fmt.Println(len(byGrade["D"]), byGrade["D"] == nil)
}`,
      answer: `A [91 99] 2
B [85 88] 2
C [78 72] 2
0 true`,
      explanation: "Each group is built by appending in input order. Keys print sorted. The missing key \"D\" reads as a nil slice with length 0, and reading it does not insert it.",
    },
    {
      kind: 'mcq',
      prompt: 'Which is a correct, idiomatic membership test for `set := map[int]struct{}{}`?',
      options: ['`if set[x] { ... }`', '`if set[x] != nil { ... }`', '`if _, ok := set[x]; ok { ... }`', '`if set.Contains(x) { ... }`'],
      answer: 2,
      explanation: "The element type is `struct{}`, which is neither a bool nor nilable. Comma-ok reports presence.",
    },
    {
      kind: 'findbug',
      prompt: 'This should print `map[a:[1 3] b:[2]]` but prints `map[]`. Click the line with the bug.',
      code: `func main() {
	pairs := []struct {
		k string
		v int
	}{{"a", 1}, {"b", 2}, {"a", 3}}
	groups := map[string][]int{}
	for _, p := range pairs {
		g := groups[p.k]
		g = append(g, p.v)
	}
	fmt.Println(groups)
}`,
      bugLines: [9],
      explanation: "`g` is a copy of the map's value; the appended slice is never stored. Replace lines 8–9 with `groups[p.k] = append(groups[p.k], p.v)`.",
    },
  ],
  exercises: [
    {
      id: 'l2-maps-idioms-ex1',
      title: 'Top words',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `TopWords(text string, n int) []string`: split `text` with `strings.Fields`, lowercase each word, count them, and return the `n` most frequent words. Order by count descending, ties alphabetically. Return fewer than `n` if there are fewer distinct words.",
        "`TopWords(\"b a B c a b\", 2)` → `[b a]` (b: 3, a: 2).",
      ),
      starter: `package main

import (
	"fmt"
)

// TopWords returns the n most frequent words (case-insensitive).
func TopWords(text string, n int) []string {
	// TODO: count with a map, then sort the keys by (count desc, word asc).
	return nil
}

func main() {
	fmt.Println(TopWords("b a B c a b", 2))
}`,
      solution: `package main

import (
	"cmp"
	"fmt"
	"maps"
	"slices"
	"strings"
)

// TopWords returns the n most frequent words (case-insensitive).
func TopWords(text string, n int) []string {
	counts := map[string]int{}
	for _, w := range strings.Fields(text) {
		counts[strings.ToLower(w)]++
	}
	words := slices.Collect(maps.Keys(counts))
	slices.SortFunc(words, func(a, b string) int {
		return cmp.Or(cmp.Compare(counts[b], counts[a]), cmp.Compare(a, b))
	})
	return words[:min(n, len(words))]
}

func main() {
	fmt.Println(TopWords("b a B c a b", 2))
}`,
      hints: [
        "Count with `counts[strings.ToLower(w)]++`.",
        "Get the keys as a slice with `slices.Collect(maps.Keys(counts))`.",
        "Sort with `slices.SortFunc` and `cmp.Or(cmp.Compare(counts[b], counts[a]), cmp.Compare(a, b))`, then return `words[:min(n, len(words))]`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestTopWords(t *testing.T) {
	cases := []struct {
		text string
		n    int
		want []string
	}{
		{"b a B c a b", 2, []string{"b", "a"}},
		{"b a B c a b", 10, []string{"b", "a", "c"}},
		{"x y z", 2, []string{"x", "y"}},
		{"Go go GO rust Rust zig", 3, []string{"go", "rust", "zig"}},
	}
	for _, c := range cases {
		if got := TopWords(c.text, c.n); !slices.Equal(got, c.want) {
			t.Errorf("TopWords(%q, %d) = %q, want %q", c.text, c.n, got, c.want)
		}
	}
	if got := TopWords("", 3); len(got) != 0 {
		t.Errorf("TopWords(\\"\\", 3) = %q, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestTopWords` passes.',
    },
  ],
  summary: [
    'Zero values make `m[k]++` (counting) and `m[k] = append(m[k], v)` (grouping) work without existence checks.',
    'Sets are `map[K]struct{}` (comma-ok) or `map[K]bool` (`if set[x]`).',
    '`slices.Sorted(maps.Keys(m))` gives deterministic iteration; `maps.Keys` is an iterator, not a slice.',
    'Combine a set and a slice to dedupe while preserving order.',
  ],
  furtherReading: [
    { title: 'Go maps in action', url: 'https://go.dev/blog/maps', kind: 'blog' },
    { title: 'Package maps', url: 'https://pkg.go.dev/maps', kind: 'package' },
    { title: 'Range Over Function Types (iterators)', url: 'https://go.dev/blog/range-functions', kind: 'blog' },
    { title: 'Effective Go: Maps', url: 'https://go.dev/doc/effective_go#maps', kind: 'official' },
  ],
  thinking: {
    model:
      'A Go map behaves as if every possible key is already present, holding the zero value. Sets, counters and groups all fall out of choosing a value type whose zero value means "nothing yet": `false`, `0` or a nil slice.',
    questions: [
      'What does the zero value of my value type mean, and is that the right "missing" answer?',
      'Do I need to tell "absent" apart from "present with the zero value"? If so, use comma-ok.',
      'Does the output depend on iteration order? Then sort the keys.',
      'Do I need to keep the original order of first appearance (a slice alongside the map)?',
      'Is this map shared across goroutines?',
    ],
    approach: [
      'Name the structure you need: set, counter, multimap, or index.',
      'Pick the value type whose zero value lets you skip existence checks (`bool`, `int`, `[]T`, `struct{}`).',
      'Write the update as one line (`m[k]++`, `m[k] = append(m[k], v)`, `m[k] = true`).',
      'Wherever output must be stable (tests, logs, API responses), iterate `slices.Sorted(maps.Keys(m))`.',
      'If order of first appearance matters, keep a slice and use the map only as a "seen" set.',
    ],
    rulesOfThumb: [
      '`map[K]bool` reads more simply (`if seen[x]`); `map[K]struct{}` saves a little memory and needs comma-ok. Pick one per codebase.',
      'If you write `if _, ok := m[k]; !ok { m[k] = 0 }` before counting, delete it; the zero value already does that.',
      'Never let map iteration order leak into anything a human or a test compares.',
      'For tiny fixed sets (a handful of values), a `switch` or `slices.Contains` can be clearer than a map.',
    ],
    misconceptions: [
      {
        myth: 'Map iteration order is insertion order, or at least stable between runs.',
        reality: 'Order is unspecified and the runtime deliberately varies it. Sort the keys whenever order matters.',
      },
      {
        myth: '`maps.Keys(m)` returns a slice of keys.',
        reality: 'It returns an iterator. Wrap it in `slices.Collect` or `slices.Sorted` to get a slice.',
      },
    ],
    models: ['zero-value-useful', 'run-it-in-your-head'],
  },
}
