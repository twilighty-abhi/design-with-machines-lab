import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

func main() {
	seen := map[[2]int]bool{}
	p := [2]int{1, 2}
	seen[p] = true
	p[0] = 9
	fmt.Println(seen[p], seen[[2]int{1, 2}])
}`

const M = 'map1'

export const lesson: Lesson = {
  id: 'l2-arrays-when',
  moduleId: 'l2-m01-arrays',
  title: 'When arrays are the right tool',
  minutes: 8,
  glossary: ['array', 'comparable', 'map', 'slice'],
  objectives: [
    'Use arrays as composite map keys (grid coordinates, count signatures)',
    'Work with fixed-size results such as `sha256.Sum256`, and slice them when an API needs `[]byte`',
    'Use a fixed buffer `[N]byte` and enum-indexed lookup tables',
    'Explain why ordinary code uses slices instead',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Most Go code never declares an array directly: slices are more flexible and just as fast. But arrays have three properties slices lack, and each one creates a real use case.",
    "1. **Comparable**: arrays of comparable elements support `==`, so they can be **map keys**. A slice can never be a map key.\n2. **Fixed size in the type**: a function returning `[32]byte` promises exactly 32 bytes, checked by the compiler. Hash digests, IPv4/IPv6 addresses and UUIDs use this.\n3. **No header, no separate allocation**: a `[64]byte` buffer is just 64 bytes inside its struct or frame.",
    "When none of those matter (the length depends on data, or you need to grow), use a slice.",
  ),
  analogy: md(
    "A slice is a shopping list on a notepad: add lines, cross some off, share the page. An array is a license plate: a fixed number of characters, and two plates are \"the same\" exactly when every character matches. That is what makes plates usable as keys in a registry.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'An array key is copied into the map',
        code: traceCode,
        steps: [
          {
            line: 6,
            note: '`seen` is a map keyed by `[2]int`. The map value is a reference to a runtime table, shown here on the heap.',
            frames: [{ func: 'main', vars: [{ name: 'seen', type: 'map[[2]int]bool', value: 'map[]', pointsTo: M, changed: true }] }],
            heap: [{ id: M, label: 'map table', fields: [] }],
          },
          {
            line: 7,
            note: '`p` is an ordinary array value in `main`.',
            frames: [{ func: 'main', vars: [
              { name: 'seen', type: 'map[[2]int]bool', value: 'map[]', pointsTo: M },
              { name: 'p', type: '[2]int', value: '[1 2]', addr: '0xc000012090', changed: true },
            ] }],
            heap: [{ id: M, label: 'map table', fields: [] }],
          },
          {
            line: 8,
            note: '`seen[p] = true` hashes the two ints and stores a **copy** of the array as the key.',
            frames: [{ func: 'main', vars: [
              { name: 'seen', type: 'map[[2]int]bool', value: 'map[[1 2]:true]', pointsTo: M, changed: true },
              { name: 'p', type: '[2]int', value: '[1 2]', addr: '0xc000012090' },
            ] }],
            heap: [{ id: M, label: 'map table', fields: [{ name: '[1 2]', type: 'bool', value: 'true', changed: true }] }],
          },
          {
            line: 9,
            note: 'Changing `p` does not touch the key inside the map: the key was copied by value.',
            frames: [{ func: 'main', vars: [
              { name: 'seen', type: 'map[[2]int]bool', value: 'map[[1 2]:true]', pointsTo: M },
              { name: 'p', type: '[2]int', value: '[9 2]', addr: '0xc000012090', changed: true },
            ] }],
            heap: [{ id: M, label: 'map table', fields: [{ name: '[1 2]', type: 'bool', value: 'true' }] }],
          },
          {
            line: 10,
            note: '`seen[p]` looks up `[9 2]`: no such key, so the zero value `false`. `seen[[2]int{1, 2}]` builds an equal array and finds the entry.',
            frames: [{ func: 'main', vars: [
              { name: 'seen', type: 'map[[2]int]bool', value: 'map[[1 2]:true]', pointsTo: M },
              { name: 'p', type: '[2]int', value: '[9 2]', addr: '0xc000012090' },
            ] }],
            heap: [{ id: M, label: 'map table', fields: [{ name: '[1 2]', type: 'bool', value: 'true' }] }],
            output: 'false true\n',
          },
        ],
      },
    },
    caption: md(
      "Array keys are compared by **contents**, and the map keeps its own copy. That is exactly the behavior you want for coordinates or signatures. A slice key would be ambiguous (contents or identity? what if it changes later?), so Go forbids it. The map table is a simplified model; addresses are illustrative.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Map keys must be **comparable**. Arrays are comparable when their element type is; slices, maps and functions are not.\n- Slicing an array requires an **addressable** operand. A variable is addressable; a function's return value is not, so `f()[:]` on an array result does not compile. Store it in a variable first.\n- A slice of an array (`buf[:n]`) shares the array's memory: no copy is made.\n- In an indexed array literal, the indexes may be any constant expressions, including typed constants such as enum values: `[...]string{Monday: \"Mon\"}`.",
    "### gc implementation detail",
    "Hashing an array key hashes its elements in place; for `[2]int` that is 16 bytes, with no allocation. A `map[[2]int]V` is usually more efficient than building a `string` key like `fmt.Sprint(x, \",\", y)`, which allocates on every lookup. Small arrays in local variables typically stay on the stack, though escape analysis has the final say (for example, slicing an array and passing that slice to a function that retains it forces it to the heap).",
  ),
  deepDive: md(
    "### Standard library examples",
    "- `crypto/sha256.Sum256(data []byte) [32]byte` and `crypto/md5.Sum` return arrays, so you can compare digests with `==` and use them as keys.\n- `net/netip.Addr.As4()` returns `[4]byte` and `As16()` returns `[16]byte`.\n- `crypto/sha256.Size` is the constant 32, so `[sha256.Size]byte` is a valid type.",
    "### Arrays inside structs",
    "A struct like `type Board struct{ cells [9]byte }` is comparable and copyable as a whole, which makes it great for small game states: you can store whole boards in a `map[Board]bool` to detect repeated positions.",
    fence(`type Board struct{ cells [9]byte }

seen := map[Board]bool{}
seen[b] = true // whole board as a key`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"fmt"
)

type Weekday int

const (
	Sunday Weekday = iota
	Monday
	Tuesday
)

var dayNames = [...]string{Sunday: "Sun", Monday: "Mon", Tuesday: "Tue"}

func main() {
	visited := map[[2]int]bool{}
	visited[[2]int{0, 0}] = true
	visited[[2]int{1, 2}] = true
	fmt.Println(visited[[2]int{1, 2}], visited[[2]int{2, 1}], len(visited))

	a := sha256.Sum256([]byte("hello"))
	b := sha256.Sum256([]byte("hello"))
	fmt.Println(len(a), a == b)
	fmt.Printf("%x\\n", a[:4])

	var buf [8]byte
	n := copy(buf[:], "gopher!!!")
	fmt.Println(n, string(buf[:n]))

	fmt.Println(dayNames[Monday], len(dayNames))
}`,
    expectedOutput: `true false 2
32 true
2cf24dba
8 gopher!!
Mon 3`,
  },
  walkthrough: [
    { lines: [19, 22], text: "`[2]int` coordinates as map keys. `{1, 2}` and `{2, 1}` are different keys because arrays compare element by element in order." },
    { lines: [24, 26], text: "`sha256.Sum256` returns a `[32]byte`, so the size is guaranteed by the type and two digests compare with `==`." },
    { lines: [27, 27], text: "`a[:4]` slices the array to pass the first 4 bytes to `Printf`. This works because `a` is a variable (addressable)." },
    { lines: [29, 31], text: "A fixed 8-byte buffer. `copy` into `buf[:]` copies at most 8 bytes and returns the count, so the ninth byte is dropped." },
    { lines: [8, 16], text: "An enum-indexed lookup table: the indexed literal uses the constants themselves, so the table stays correct even if the constants are reordered." },
    { lines: [33, 33], text: "Indexing with a `Weekday` constant works because array indexes may be any integer type." },
  ],
  mistakes: [
    {
      title: 'Trying to use a slice as a map key',
      wrong: `visited := map[[]int]bool{}`,
      right: `visited := map[[2]int]bool{}`,
      explanation: md(
        "Slices are not comparable, so they cannot be keys:",
        fence(`./main.go:13:11: invalid map key type []int`, 'text'),
        "When the key has a fixed number of parts, use an array (or a small struct like `struct{ X, Y int }`).",
      ),
    },
    {
      title: 'Slicing an array returned by a function',
      wrong: `sum := sha256.Sum256(data)[:]`,
      right: `digest := sha256.Sum256(data)
sum := digest[:]`,
      explanation: md(
        "A slice must point into some variable's memory, and a call result is not a variable:",
        fence(`./main.go:10:7: cannot slice unaddressable value sha256.Sum256(data) (value of type [32]byte)`, 'text'),
      ),
    },
    {
      title: 'Writing to an array element stored in a map',
      wrong: `counts := map[string][2]int{}
counts["a"][0]++`,
      right: `c := counts["a"]
c[0]++
counts["a"] = c`,
      explanation: md(
        "Map values are not addressable, so you cannot modify part of one in place:",
        fence(`./main.go:12:2: cannot assign to counts["a"][0] (neither addressable nor a map index expression)`, 'text'),
        "Read the value, modify the copy, write it back.",
      ),
    },
    {
      title: 'Using a big array where a slice belongs',
      wrong: `func process(data [1 << 20]byte) { ... } // copies 1 MiB per call`,
      right: `func process(data []byte) { ... } // copies a 24-byte header`,
      explanation: "Large arrays are copied on every call and assignment, and they lock callers into one exact length. If the size is not a fixed fact of the domain, take a slice.",
    },
  ],
  bestPractices: [
    "Reach for an array when the size is part of the meaning: digests, addresses, coordinates, fixed game boards.",
    "Use `[N]T` (or a small struct) for composite map keys instead of formatting a string key.",
    "Keep hash results as `[32]byte` values; convert to a slice (`d[:]`) only at the call that needs `[]byte`.",
    "Use enum-indexed literals `[...]string{Monday: \"Mon\"}` for small lookup tables.",
    "Default to slices for everything else.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A `[26]int` letter count works as an anagram signature. What does this print?',
      code: `package main

import "fmt"

func key(w string) [26]int {
	var k [26]int
	for _, r := range w {
		k[r-'a']++
	}
	return k
}

func main() {
	groups := map[[26]int][]string{}
	for _, w := range []string{"listen", "silent", "enlist", "google", "banana"} {
		groups[key(w)] = append(groups[key(w)], w)
	}
	fmt.Println(len(groups), groups[key("tinsel")])
}`,
      answer: '3 [listen silent enlist]',
      explanation: "Anagrams have identical letter counts, so their `[26]int` keys are equal. Three distinct signatures exist (listen/silent/enlist, google, banana). \"tinsel\" has the same counts as \"listen\", so it finds that group.",
    },
    {
      kind: 'mcq',
      prompt: 'Which type can be used as a map key?',
      options: ['`[]string`', '`[3][]int`', '`[4]byte`', '`map[string]int`'],
      answer: 2,
      explanation: "`[4]byte` is an array of a comparable type, so it is comparable. `[3][]int` is an array but its elements are slices, which are not comparable.",
    },
    {
      kind: 'mcq',
      prompt: 'You need to read a variable number of lines from a file into memory. What type fits?',
      options: ['`[1000]string`, big enough for most files', '`[]string`', '`[...]string`', '`*[1000]string`'],
      answer: 1,
      explanation: "The count depends on the data, so the size is not part of the meaning. A slice grows as needed; a fixed array would waste memory or overflow.",
    },
  ],
  exercises: [
    {
      id: 'l2-arrays-when-ex1',
      title: 'Count visited grid cells',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "A robot starts at `(0, 0)` and follows a string of moves: `U` (y+1), `D` (y-1), `L` (x-1), `R` (x+1). Implement `CountVisited(moves string) int` that returns how many **distinct** cells it visits, including the start.",
        "- `CountVisited(\"\")` → 1\n- `CountVisited(\"UDUD\")` → 2\n- `CountVisited(\"URDL\")` → 4\n\nUse a map keyed by a `[2]int` position. Ignore any other characters.",
      ),
      starter: `package main

import "fmt"

// CountVisited returns the number of distinct cells visited.
func CountVisited(moves string) int {
	// TODO: keep pos := [2]int{0, 0} and a map[[2]int]bool of visited cells.
	return 0
}

func main() {
	fmt.Println(CountVisited("URDL"))
}`,
      solution: `package main

import "fmt"

// CountVisited returns the number of distinct cells visited.
func CountVisited(moves string) int {
	pos := [2]int{0, 0}
	seen := map[[2]int]bool{pos: true}
	for _, m := range moves {
		switch m {
		case 'U':
			pos[1]++
		case 'D':
			pos[1]--
		case 'L':
			pos[0]--
		case 'R':
			pos[0]++
		default:
			continue
		}
		seen[pos] = true
	}
	return len(seen)
}

func main() {
	fmt.Println(CountVisited("URDL"))
}`,
      hints: [
        "Mark the start before the loop: `seen := map[[2]int]bool{pos: true}`.",
        "Update `pos[0]` (x) or `pos[1]` (y) with a `switch` on each rune, then store `seen[pos] = true`. The map keeps its own copy of the key, so mutating `pos` afterwards is safe.",
        "The answer is `len(seen)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestCountVisited(t *testing.T) {
	cases := map[string]int{
		"":          1,
		"UDUD":      2,
		"URDL":      4,
		"RRRR":      5,
		"RRLL":      3,
		"UxRy":      3,
		"RURDDLLUU": 9,
	}
	for in, want := range cases {
		if got := CountVisited(in); got != want {
			t.Errorf("CountVisited(%q) = %d, want %d", in, got, want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestCountVisited` passes.',
    },
  ],
  summary: [
    'Arrays are comparable, so they work as map keys; slices never can.',
    'A size in the type documents and enforces a fixed fact (digests, addresses, boards).',
    'Slice an array variable (`a[:]`) to pass it to APIs taking slices; a returned array must be stored first.',
    'Use enum-indexed array literals for small lookup tables.',
    'If the size depends on data, use a slice.',
  ],
  furtherReading: [
    { title: 'Language spec: Comparison operators', url: 'https://go.dev/ref/spec#Comparison_operators', kind: 'spec' },
    { title: 'Language spec: Map types', url: 'https://go.dev/ref/spec#Map_types', kind: 'spec' },
    { title: 'Package crypto/sha256', url: 'https://pkg.go.dev/crypto/sha256', kind: 'package' },
    { title: 'Arrays, slices (and strings): The mechanics of append', url: 'https://go.dev/blog/slices', kind: 'blog' },
  ],
  thinking: {
    model: 'Reach for an array when the size is a fact of the domain, like a 32-byte digest, a 3×3 board or a coordinate pair, rather than a property of the data. Being a comparable value is the array\'s superpower: it can be a map key, compared with `==` and copied safely.',
    questions: [
      'Is the size fixed by a spec or the domain, not by input?',
      'Do I need this value as a map key or to compare it with `==`?',
      'Do I need to pass it to an API that takes a slice, and is it addressable?',
      'Would a slice be simpler because the size might change?',
    ],
    approach: [
      'Name the fixed fact the array encodes (digest length, grid size, enum count).',
      'Use the array as a map key when you need composite or fixed-width keys.',
      'Store a returned array in a variable before slicing it with `a[:]`.',
      'For enum-indexed lookup tables, use an indexed array literal sized by the enum count.',
    ],
    rulesOfThumb: [
      'If you are tempted to make the array "big enough", you wanted a slice.',
      'Map elements are not addressable: read the array out, change it, write it back.',
      'Arrays of comparable types make great composite keys; slices never can be keys.',
    ],
    misconceptions: [
      {
        myth: 'Arrays are a legacy feature you never use in modern Go.',
        reality: 'They back every slice and are the right tool for digests, fixed buffers, composite keys and small tables.',
      },
    ],
    models: ['name-the-tradeoff', 'invariants-first'],
  },
}
