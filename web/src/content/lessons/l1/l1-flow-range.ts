import type { Lesson } from '../../../types/content.ts'

const traceCode = `package main

import "fmt"

func main() {
	words := []string{"go", "is", "fun"}
	var prints []func()
	for i, w := range words {
		prints = append(prints, func() {
			fmt.Println(i, w)
		})
	}
	for _, p := range prints {
		p()
	}
}`

const wordsArr = {
	id: 'words',
	label: '[3]string (backing array)',
	fields: [
		{ name: '[0]', type: 'string', value: '"go"' },
		{ name: '[1]', type: 'string', value: '"is"' },
		{ name: '[2]', type: 'string', value: '"fun"' },
	],
}
const env = (n: number, i: number, w: string) => ({
	id: `env${n}`,
	label: `closure env #${n}`,
	fields: [
		{ name: 'i', type: 'int', value: String(i) },
		{ name: 'w', type: 'string', value: `"${w}"` },
	],
})
const env1 = env(1, 0, 'go')
const env2 = env(2, 1, 'is')
const env3 = env(3, 2, 'fun')
const printsArr = (n: number, changed = false) => ({
	id: 'parr',
	label: `[]func() backing array (cap ${n === 3 ? 4 : n})`,
	fields: Array.from({ length: n }, (_, k) => ({
		name: `[${k}]`,
		type: 'func()',
		value: `closure #${k + 1}`,
		pointsTo: `env${k + 1}`,
		changed: changed && k === n - 1,
	})),
})
const wordsVar = { name: 'words', type: '[]string', value: '[go is fun]', addr: '0xc000010018', pointsTo: 'words' }
const printsVar = (n: number, changed = false) => ({
	name: 'prints',
	type: '[]func()',
	value: `len ${n}, cap ${n === 3 ? 4 : n}`,
	addr: '0xc000010030',
	pointsTo: 'parr',
	changed,
})

export const lesson: Lesson = {
	id: 'l1-flow-range',
	moduleId: 'l1-m7-control-flow',
	title: 'range',
	minutes: 14,
	glossary: ['range', 'iterator', 'loop-variable', 'rune', 'utf-8', 'blank-identifier', 'array', 'slice'],
	objectives: [
		'Range over integers, strings, slices/arrays and maps, knowing exactly what each yields',
		'Explain why ranging a string yields runes at byte offsets',
		'Remember that the range value is a copy and that map order is unspecified',
		'Explain per-iteration loop variables (Go 1.22) and how closures capture them',
	],
	skills: ['fundamentals', 'data-structures'],
	intro: `\`for … range\` is Go’s iteration form. You put \`range x\` where the loop clauses would go, and Go hands you one or two **iteration values** per step. What you get depends on the type of \`x\`:

- **integer \`n\`** (Go 1.22+): \`0 … n-1\` — \`for i := range 10\`.
- **slice / array**: index and a **copy** of the element.
- **string**: the **byte offset** and the **rune** (Unicode code point) decoded from UTF-8 — not bytes.
- **map**: key and value, in **unspecified order**.
- **channel**: each received value until the channel is closed (Level 4).
- **function iterators** (Go 1.23+): \`func(yield func(…) bool)\` — “range-over-func”, used by \`maps.Keys\`, \`slices.All\` and friends (Level 3).

Either value can be dropped: \`for i := range s\` (index only), \`for _, v := range s\` (value only), or \`for range s\` (neither). Go refuses unused variables, so you *must* use \`_\` when you only want the value.

Why does Go have \`range\` at all? It removes the off-by-one and wrong-length bugs of manual indexing, decodes UTF-8 correctly without extra libraries, and gives one uniform syntax across all built-in collections.`,
	analogy: `\`range\` is a **conveyor belt with a photocopier**: each item passes by and you get a *photocopy* (the value) plus its slot number (the index). Scribbling on the photocopy doesn’t change the original — to change the original, use the slot number and reach into the belt (\`s[i] = …\`). And for maps the belt is loaded in a different order every time.`,
	visual: {
		spec: {
			kind: 'exec',
			props: {
				title: 'Per-iteration loop variables (Go 1.22+)',
				code: traceCode,
				steps: [
					{ line: 6, note: '`words` is a slice header pointing at a backing array of three strings.', frames: [{ func: 'main', vars: [{ ...wordsVar, changed: true }] }], heap: [wordsArr] },
					{ line: 7, note: '`prints` starts as a nil slice of functions.', frames: [{ func: 'main', vars: [wordsVar, { name: 'prints', type: '[]func()', value: '[]', addr: '0xc000010030', changed: true }] }], heap: [wordsArr] },
					{ line: 8, note: 'Iteration 1: **new** variables `i` and `w` are created for this iteration, holding 0 and a copy of `words[0]`.', frames: [{ func: 'main', vars: [wordsVar, { name: 'prints', type: '[]func()', value: '[]', addr: '0xc000010030' }, { name: 'i', type: 'int', value: '0', addr: '0xc000012080', changed: true }, { name: 'w', type: 'string', value: '"go"', addr: '0xc000014000', changed: true }] }], heap: [wordsArr] },
					{ line: 9, note: 'The function literal captures **this iteration’s** `i` and `w`. The closure must outlive the iteration, so its captured state lives in a closure environment (escape analysis puts it on the heap).', frames: [{ func: 'main', vars: [wordsVar, printsVar(1, true), { name: 'i', type: 'int', value: '0', addr: '0xc000012080' }, { name: 'w', type: 'string', value: '"go"', addr: '0xc000014000' }] }], heap: [wordsArr, printsArr(1, true), env1] },
					{ line: 8, note: 'Iteration 2: a **fresh** `i` and `w` at different addresses. Before Go 1.22 this would have been the *same* `i` and `w`, overwritten.', frames: [{ func: 'main', vars: [wordsVar, printsVar(1), { name: 'i', type: 'int', value: '1', addr: '0xc0000120a0', changed: true }, { name: 'w', type: 'string', value: '"is"', addr: '0xc000014020', changed: true }] }], heap: [wordsArr, printsArr(1), env1] },
					{ line: 9, note: 'Closure #2 captures iteration 2’s variables. `append` grew `prints` (a new backing array; the old one becomes garbage).', frames: [{ func: 'main', vars: [wordsVar, printsVar(2, true), { name: 'i', type: 'int', value: '1', addr: '0xc0000120a0' }, { name: 'w', type: 'string', value: '"is"', addr: '0xc000014020' }] }], heap: [wordsArr, printsArr(2, true), env1, env2] },
					{ line: 8, note: 'Iteration 3: fresh `i` = 2, `w` = "fun".', frames: [{ func: 'main', vars: [wordsVar, printsVar(2), { name: 'i', type: 'int', value: '2', addr: '0xc0000120c0', changed: true }, { name: 'w', type: 'string', value: '"fun"', addr: '0xc000014040', changed: true }] }], heap: [wordsArr, printsArr(2), env1, env2] },
					{ line: 9, note: 'Closure #3 captures iteration 3’s variables. Three closures, three distinct environments.', frames: [{ func: 'main', vars: [wordsVar, printsVar(3, true), { name: 'i', type: 'int', value: '2', addr: '0xc0000120c0' }, { name: 'w', type: 'string', value: '"fun"', addr: '0xc000014040' }] }], heap: [wordsArr, printsArr(3, true), env1, env2, env3] },
					{ line: 13, note: 'The first loop is over; its `i` and `w` are out of scope, but each closure keeps its own captured values alive. `p` gets closure #1.', frames: [{ func: 'main', vars: [wordsVar, printsVar(3), { name: 'p', type: 'func()', value: 'closure #1', pointsTo: 'env1', changed: true }] }], heap: [wordsArr, printsArr(3), env1, env2, env3] },
					{ line: 10, note: 'Calling closure #1 runs the literal’s body with **its** environment: prints `0 go`.', frames: [{ func: 'main', vars: [wordsVar, printsVar(3), { name: 'p', type: 'func()', value: 'closure #1', pointsTo: 'env1' }] }, { func: 'main.func1 (closure #1)', vars: [{ name: 'i', type: 'int', value: '0' }, { name: 'w', type: 'string', value: '"go"' }] }], heap: [wordsArr, printsArr(3), env1, env2, env3], output: '0 go\n' },
					{ line: 10, note: 'Closure #2 prints `1 is` — not `2 fun`, because it captured a different `i` and `w`.', frames: [{ func: 'main', vars: [wordsVar, printsVar(3), { name: 'p', type: 'func()', value: 'closure #2', pointsTo: 'env2', changed: true }] }, { func: 'main.func1 (closure #2)', vars: [{ name: 'i', type: 'int', value: '1' }, { name: 'w', type: 'string', value: '"is"' }] }], heap: [wordsArr, printsArr(3), env1, env2, env3], output: '0 go\n1 is\n' },
					{ line: 10, note: 'Closure #3 prints `2 fun`.', frames: [{ func: 'main', vars: [wordsVar, printsVar(3), { name: 'p', type: 'func()', value: 'closure #3', pointsTo: 'env3', changed: true }] }, { func: 'main.func1 (closure #3)', vars: [{ name: 'i', type: 'int', value: '2' }, { name: 'w', type: 'string', value: '"fun"' }] }], heap: [wordsArr, printsArr(3), env1, env2, env3], output: '0 go\n1 is\n2 fun\n' },
					{ line: 16, note: '`main` returns. Under pre-1.22 semantics this program would have printed `2 fun` three times.', frames: [{ func: 'main', vars: [wordsVar, printsVar(3)] }], heap: [wordsArr, printsArr(3), env1, env2, env3], output: '0 go\n1 is\n2 fun\n' },
				],
			},
		},
		caption: `Step through how each iteration gets **its own** \`i\` and \`w\` (Go 1.22+), and each closure keeps its own copy alive. Addresses are illustrative. The “closure env” boxes are a model: gc stores captured variables in a small closure object, and because these variables are never reassigned after capture it may simply copy their values into it; escape analysis decides whether that lives on the heap or the stack.`,
	},
	internals: `**Spec guarantees.**

- The range expression is **evaluated once**, before the loop starts. For a slice, the length is fixed at that moment: appending inside the loop does not add iterations. Ranging over an **array value** iterates over a copy of the array.
- The iteration values are assigned to the iteration variables as if by assignment — so \`v\` is a **copy** of the element. Modifying \`v\` never changes the collection.
- **Strings**: iteration is over Unicode code points. The index is the byte offset of the rune’s first byte; an invalid UTF-8 byte yields \`0xFFFD\` (the replacement character) and advances one byte.
- **Maps**: “The iteration order over maps is not specified and is not guaranteed to be the same from one iteration to the next.” Entries deleted before being reached are not produced; entries added during iteration may or may not be.
- **Integers** (Go 1.22): \`range n\` yields \`0 … n-1\`; if \`n <= 0\` the loop body does not run.
- **Per-iteration variables** (Go 1.22): with \`:=\`, each iteration has its own new variables — for modules whose \`go.mod\` says \`go 1.22\` or later.

**Runtime implementation details.** The gc runtime deliberately **randomises** where map iteration starts, so code that accidentally depends on order breaks quickly in tests instead of years later. A string range decodes UTF-8 inline (a fast path for ASCII bytes). Ranging over a slice compiles to an indexed loop over a snapshot of the slice header — no iterator allocation.`,
	deepDive: `**Range-over-func (Go 1.23).** You can range over functions of the forms \`func(yield func() bool)\`, \`func(yield func(K) bool)\` and \`func(yield func(K, V) bool)\`. The compiler turns the loop body into the \`yield\` callback; \`break\` makes \`yield\` return false. The standard library uses this pattern in \`maps.Keys\`, \`maps.Values\`, \`slices.All\` and \`slices.Backward\` (package \`iter\` names the types \`iter.Seq\` and \`iter.Seq2\`). The example below already uses one: \`maps.Keys(ages)\` is an iterator, and \`slices.Sorted\` collects and sorts it.

**Ranging over pointers to arrays.** \`for i := range &arr\` avoids copying a large array; for slices there is no copy problem because only the header is copied.`,
	example: {
		code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

func main() {
	// Integers (Go 1.22+): 0, 1, 2.
	for i := range 3 {
		fmt.Println("int", i)
	}

	// Strings: byte offset + rune (decoded from UTF-8).
	for i, r := range "héllo" {
		fmt.Printf("%d:%c ", i, r)
	}
	fmt.Println()

	// Slices: index + a COPY of each element. Write through the index.
	nums := []int{10, 20, 30}
	for i, v := range nums {
		nums[i] = v * 2
	}
	fmt.Println(nums)

	// Value only: use _ for the index you don't need.
	total := 0
	for _, v := range nums {
		total += v
	}
	fmt.Println("total", total)

	// Maps: order is unspecified, so sort the keys for stable output.
	ages := map[string]int{"bob": 31, "alice": 29, "carol": 35}
	for _, name := range slices.Sorted(maps.Keys(ages)) {
		fmt.Println(name, ages[name])
	}
}
`,
		runnable: true,
		expectedOutput: `int 0
int 1
int 2
0:h 1:é 3:l 4:l 5:o
[20 40 60]
total 120
alice 29
bob 31
carol 35`,
	},
	walkthrough: [
		{ lines: [11, 13], text: '`range 3` (Go 1.22+) yields 0, 1, 2 — the neatest way to repeat something n times.' },
		{ lines: [16, 19], text: 'Ranging a string yields **runes**. `é` takes two bytes in UTF-8, so the offset jumps from 1 to 3. Indexing `s[i]` would give you bytes instead.' },
		{ lines: [22, 26], text: '`v` is a copy. To modify the slice, assign through the index: `nums[i] = v * 2`.' },
		{ lines: [29, 33], text: 'When you only need the value, the index must be `_` — an unused named variable would not compile.' },
		{ lines: [36, 39], text: 'Map order is unspecified. `maps.Keys` returns an iterator (Go 1.23 range-over-func), `slices.Sorted` collects it into a sorted slice, and ranging over that slice is deterministic.' },
	],
	mistakes: [
		{
			title: 'Modifying the copy instead of the element',
			wrong: `nums := []int{10, 20, 30}
for _, n := range nums {
	n *= 2 // changes the copy only
}
fmt.Println(nums) // [10 20 30]`,
			right: `for i := range nums {
	nums[i] *= 2
}
fmt.Println(nums) // [20 40 60]`,
			explanation: 'The value variable is a fresh copy of each element. This compiles (the assignment counts as a use) and silently does nothing. Index into the slice to modify it.',
		},
		{
			title: 'Depending on map iteration order',
			wrong: `for k, v := range m {
	fmt.Println(k, v) // order differs run to run
}`,
			right: `for _, k := range slices.Sorted(maps.Keys(m)) {
	fmt.Println(k, m[k])
}`,
			explanation: 'The spec leaves map order unspecified and the runtime randomises it on purpose. Sort the keys when output order matters (tests, logs, UIs).',
		},
		{
			title: 'Declaring an index you never use',
			wrong: `for i, v := range s {
	fmt.Println(v)
}`,
			right: `for _, v := range s {
	fmt.Println(v)
}`,
			explanation: 'Compile error: `declared and not used: i`. Use the blank identifier `_` for values you do not need.',
		},
		{
			title: 'Treating string indexes as character positions',
			wrong: `s := "héllo"
for i := 0; i < len(s); i++ {
	fmt.Printf("%c", s[i]) // prints bytes: hÃ©llo
}`,
			right: `for _, r := range s {
	fmt.Printf("%c", r) // héllo
}`,
			explanation: '`len(s)` and `s[i]` work on bytes. Multi-byte characters are split into meaningless bytes. `range` decodes UTF-8 into runes.',
		},
	],
	bestPractices: [
		'Use `for i := range n` for counted loops (Go 1.22+).',
		'Write `for i := range s` when you only need indexes, `for _, v := range s` for values.',
		'Never rely on map order; sort keys (`slices.Sorted(maps.Keys(m))`) when determinism matters.',
		'Range over strings to process characters; index bytes only when you really mean bytes.',
		'Remember the range expression is evaluated once — appending to the slice inside the loop won’t extend the loop.',
	],
	quiz: [
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import "fmt"

func main() {
	for i, r := range "aé!" {
		fmt.Println(i, string(r))
	}
}
`,
			answer: `0 a
1 é
3 !`,
			explanation: 'The first value is the **byte offset**. `é` is 2 bytes in UTF-8, so `!` starts at offset 3.',
		},
		{
			kind: 'predict',
			prompt: 'Does appending inside the loop make it run forever?',
			code: `package main

import "fmt"

func main() {
	s := []int{1, 2, 3}
	for _, v := range s {
		s = append(s, v*10)
	}
	fmt.Println(s)
}
`,
			answer: '[1 2 3 10 20 30]',
			explanation: 'The range expression is evaluated once, so the loop runs exactly three times — the original length — even though `s` grows.',
		},
		{
			kind: 'findbug',
			prompt: '`applyDiscount` should reduce every price by 10%, but the prices are unchanged. Click the buggy line.',
			code: `package main

import "fmt"

func applyDiscount(prices []float64) {
	for _, p := range prices {
		p = p * 0.9
	}
}

func main() {
	prices := []float64{100, 50}
	applyDiscount(prices)
	fmt.Println(prices)
}
`,
			bugLines: [7],
			explanation: '`p` is a copy of each element; assigning to it changes nothing in the slice. Use `for i := range prices { prices[i] *= 0.9 }`.',
		},
		{
			kind: 'mcq',
			prompt: 'You range twice over the same unmodified map. What does the spec guarantee about the order?',
			options: ['Insertion order both times', 'Sorted key order', 'The same (arbitrary) order both times', 'Nothing — the orders may differ'],
			answer: 3,
			explanation: 'Map iteration order is unspecified and not guaranteed to be the same between iterations; gc randomises it deliberately.',
		},
	],
	exercises: [
		{
			id: 'l1-flow-range-reverse',
			title: 'Reverse a string by runes',
			kind: 'complete',
			difficulty: 'medium',
			prompt: 'Implement `reverse(s string) string` that reverses `s` **by characters (runes)**, so `"héllo"` becomes `"olléh"` — not a byte-scrambled mess. Use `range` over the string.',
			starter: `package main

import "fmt"

func reverse(s string) string {
	// TODO: range over s, building the result rune by rune
	return s
}

func main() {
	fmt.Println(reverse("héllo"))
}
`,
			solution: `package main

import "fmt"

func reverse(s string) string {
	out := ""
	for _, r := range s {
		out = string(r) + out
	}
	return out
}

func main() {
	fmt.Println(reverse("héllo"))
}
`,
			hints: [
				'`for _, r := range s` gives you each rune in order.',
				'Prepend each rune: `out = string(r) + out`.',
				'(Faster alternative for long strings: convert to `[]rune`, swap from both ends, convert back.)',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestReverse(t *testing.T) {
	cases := map[string]string{"": "", "a": "a", "abc": "cba", "héllo": "olléh", "Go 🐹": "🐹 oG"}
	for in, want := range cases {
		if got := reverse(in); got != want {
			t.Errorf("reverse(%q) = %q, want %q", in, got, want)
		}
	}
}
`,
			},
			expectedOutputDescription: 'Reverses ASCII, accented and emoji strings correctly.',
		},
		{
			id: 'l1-flow-range-invert',
			title: 'Invert a map',
			kind: 'challenge',
			difficulty: 'easy',
			prompt: 'Implement `invert(m map[string]int) map[int]string` that swaps keys and values (assume values are unique).',
			starter: `package main

import "fmt"

func invert(m map[string]int) map[int]string {
	out := map[int]string{}
	// TODO
	return out
}

func main() {
	fmt.Println(invert(map[string]int{"one": 1, "two": 2}))
}
`,
			solution: `package main

import "fmt"

func invert(m map[string]int) map[int]string {
	out := map[int]string{}
	for k, v := range m {
		out[v] = k
	}
	return out
}

func main() {
	fmt.Println(invert(map[string]int{"one": 1, "two": 2}))
}
`,
			hints: [
				'`for k, v := range m` gives each key and value (in an unspecified order — that is fine here).',
				'Store `out[v] = k`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestInvert(t *testing.T) {
	got := invert(map[string]int{"one": 1, "two": 2, "three": 3})
	want := map[int]string{1: "one", 2: "two", 3: "three"}
	if len(got) != len(want) {
		t.Fatalf("len = %d, want %d", len(got), len(want))
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("got[%d] = %q, want %q", k, got[k], v)
		}
	}
}
`,
			},
			expectedOutputDescription: 'The inverted map contains 1→"one", 2→"two", 3→"three". (fmt prints maps with sorted keys, so the printed form is stable.)',
		},
	],
	summary: [
		'`range` works on integers (1.22+), strings, arrays, slices, maps, channels and iterator functions (1.23+).',
		'Strings yield (byte offset, rune); slices yield (index, copy of element).',
		'The range expression is evaluated once; the value variable is a copy.',
		'Map iteration order is unspecified and randomised — sort keys for deterministic output.',
		'Since Go 1.22 each iteration has fresh variables, so closures capture distinct values.',
	],
	furtherReading: [
		{ title: 'The Go spec: For statements with range clause', url: 'https://go.dev/ref/spec#For_range', kind: 'spec' },
		{ title: 'Fixing For Loops in Go 1.22', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog' },
		{ title: 'Range Over Function Types', url: 'https://go.dev/blog/range-functions', kind: 'blog', note: 'How Go 1.23 iterators (range-over-func) work.' },
		{ title: 'Go by Example: Range over Built-in Types', url: 'https://gobyexample.com/range-over-built-in-types', kind: 'tutorial' },
	],
  thinking: {
    model: '`range` is a conveyor belt that hands you one item at a time, and each item is a copy placed in a fresh variable each turn (Go 1.22+). Each type defines its own belt: a slice gives index and copy, a string gives byte offset and rune, a map gives pairs in no fixed order.',
    questions: [
      'What type am I ranging over, and what do the two iteration values mean for it?',
      'Do I need to change the element, so I must index into the collection instead of using the copy?',
      'Does my code depend on map order?',
      'For strings, do I want byte offsets or rune positions?',
    ],
    approach: [
      'Name what each iteration value is (index, offset, key, value) before writing the body.',
      'Write through `s[i]` when you need to modify the element.',
      'Sort the keys first when output order matters for a map.',
      'Drop the values you do not use (`for i := range s`, `for range n`).',
    ],
    rulesOfThumb: [
      'Range copies the element; for large structs, range by index to avoid the copy or to modify.',
      'Never depend on map iteration order; Go randomises it on purpose.',
      'Since Go 1.22 each iteration has its own loop variable, so closures capture the value from that iteration.',
    ],
    misconceptions: [
      {
        myth: 'Assigning to the value variable in `for _, v := range s` updates the slice.',
        reality: '`v` is a copy; assign to `s[i]` to change the slice.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
