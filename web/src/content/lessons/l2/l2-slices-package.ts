import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"fmt"
	"slices"
)

func main() {
	nums := []int{5, 2, 8, 1}
	sorted := slices.Clone(nums)
	slices.Sort(sorted)
	head := nums[:3]
	slices.Sort(head)
	fmt.Println(nums, sorted)
}`

export const lesson: Lesson = {
  id: 'l2-slices-package',
  moduleId: 'l2-m02-slices',
  title: 'The slices package',
  minutes: 12,
  glossary: ['slice', 'type-parameter', 'comparable', 'iterator', 'backing-array'],
  objectives: [
    'Search slices with `slices.Contains`, `Index`, `IndexFunc` and `BinarySearch`',
    'Sort with `slices.Sort`, `SortFunc` and `SortStableFunc` using `cmp.Compare` comparators',
    'Use `Equal`, `Min`, `Max`, `Compact` and `Reverse`, and know which functions modify the slice in place',
    'Explain why the package is generic and when to write a loop anyway',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Before Go 1.21, everyday slice operations meant hand-written loops: \"is this value in the slice?\", \"where is it?\", \"are these two equal?\". Package `slices` (standard library since **Go 1.21**) replaces them with generic functions that work on any slice type: `[]int`, `[]string`, or a slice of your own named type.",
    "The functions are generic, so `slices.Contains(names, \"bob\")` is type-checked: passing an `int` to search a `[]string` is a compile error, not a runtime surprise. They are also tuned: `slices.Sort` uses pattern-defeating quicksort, faster than the older reflection-based `sort.Slice`.",
    "The one thing to keep in mind: some functions **read** the slice (`Contains`, `Index`, `Equal`, `Max`) and some **modify it in place** (`Sort`, `Reverse`, `Compact`, `Delete`). In-place functions change the shared backing array, exactly like an index write would.",
  ),
  analogy: md(
    "Hand-written loops are like cutting every board with a hand saw: it works, but each cut is a chance for a mistake. The `slices` package is a set of power tools with standard fittings. Just remember that a power saw cuts the board you give it; if you wanted to keep the original, cut a copy (`slices.Clone`).",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Sort works in place on the backing array',
        code: traceCode,
        steps: [
          {
            line: 9,
            note: 'The literal creates a backing array; `nums` is a header pointing at it.',
            frames: [{ func: 'main', vars: [{ name: 'nums', type: '[]int', value: '[5 2 8 1]', pointsTo: 'arrA', changed: true }] }],
            heap: [{ id: 'arrA', label: '[4]int (backing array A)', fields: [{ name: '0', type: 'int', value: '5' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] }],
          },
          {
            line: 10,
            note: '`slices.Clone` allocates a **new** backing array and copies the elements. `sorted` is independent of `nums`.',
            frames: [{ func: 'main', vars: [
              { name: 'nums', type: '[]int', value: '[5 2 8 1]', pointsTo: 'arrA' },
              { name: 'sorted', type: '[]int', value: '[5 2 8 1]', pointsTo: 'arrB', changed: true },
            ] }],
            heap: [
              { id: 'arrA', label: '[4]int (backing array A)', fields: [{ name: '0', type: 'int', value: '5' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] },
              { id: 'arrB', label: '[4]int (backing array B)', fields: [{ name: '0', type: 'int', value: '5' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] },
            ],
          },
          {
            line: 11,
            note: '`slices.Sort(sorted)` reorders array B in place. It returns nothing. Array A is untouched.',
            frames: [{ func: 'main', vars: [
              { name: 'nums', type: '[]int', value: '[5 2 8 1]', pointsTo: 'arrA' },
              { name: 'sorted', type: '[]int', value: '[1 2 5 8]', pointsTo: 'arrB', changed: true },
            ] }],
            heap: [
              { id: 'arrA', label: '[4]int (backing array A)', fields: [{ name: '0', type: 'int', value: '5' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] },
              { id: 'arrB', label: '[4]int (backing array B)', fields: [{ name: '0', type: 'int', value: '1', changed: true }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '5', changed: true }, { name: '3', type: 'int', value: '8', changed: true }] },
            ],
          },
          {
            line: 12,
            note: '`head := nums[:3]` is a window over the first three elements of array A. No copy.',
            frames: [{ func: 'main', vars: [
              { name: 'nums', type: '[]int', value: '[5 2 8 1]', pointsTo: 'arrA' },
              { name: 'sorted', type: '[]int', value: '[1 2 5 8]', pointsTo: 'arrB' },
              { name: 'head', type: '[]int', value: '[5 2 8]', pointsTo: 'arrA', changed: true },
            ] }],
            heap: [
              { id: 'arrA', label: '[4]int (backing array A)', fields: [{ name: '0', type: 'int', value: '5' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] },
              { id: 'arrB', label: '[4]int (backing array B)', fields: [{ name: '0', type: 'int', value: '1' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '5' }, { name: '3', type: 'int', value: '8' }] },
            ],
          },
          {
            line: 13,
            note: 'Sorting `head` reorders elements 0..2 of array A, so `nums` sees the change. Element 3 (outside `head`) stays put.',
            frames: [{ func: 'main', vars: [
              { name: 'nums', type: '[]int', value: '[2 5 8 1]', pointsTo: 'arrA', changed: true },
              { name: 'sorted', type: '[]int', value: '[1 2 5 8]', pointsTo: 'arrB' },
              { name: 'head', type: '[]int', value: '[2 5 8]', pointsTo: 'arrA', changed: true },
            ] }],
            heap: [
              { id: 'arrA', label: '[4]int (backing array A)', fields: [{ name: '0', type: 'int', value: '2', changed: true }, { name: '1', type: 'int', value: '5', changed: true }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] },
              { id: 'arrB', label: '[4]int (backing array B)', fields: [{ name: '0', type: 'int', value: '1' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '5' }, { name: '3', type: 'int', value: '8' }] },
            ],
          },
          {
            line: 14,
            note: 'Result: `nums` was partly sorted through `head`; `sorted` is the fully sorted clone.',
            frames: [{ func: 'main', vars: [
              { name: 'nums', type: '[]int', value: '[2 5 8 1]', pointsTo: 'arrA' },
              { name: 'sorted', type: '[]int', value: '[1 2 5 8]', pointsTo: 'arrB' },
              { name: 'head', type: '[]int', value: '[2 5 8]', pointsTo: 'arrA' },
            ] }],
            heap: [
              { id: 'arrA', label: '[4]int (backing array A)', fields: [{ name: '0', type: 'int', value: '2' }, { name: '1', type: 'int', value: '5' }, { name: '2', type: 'int', value: '8' }, { name: '3', type: 'int', value: '1' }] },
              { id: 'arrB', label: '[4]int (backing array B)', fields: [{ name: '0', type: 'int', value: '1' }, { name: '1', type: 'int', value: '2' }, { name: '2', type: 'int', value: '5' }, { name: '3', type: 'int', value: '8' }] },
            ],
            output: '[2 5 8 1] [1 2 5 8]\n',
          },
        ],
      },
    },
    caption: md(
      "`slices.Sort` takes a slice header and rearranges the elements it can see, in the backing array they share with every other slice. Clone first when the caller's order must survive. Backing arrays are drawn on the heap as a model; escape analysis decides where they really live.",
    ),
  },
  internals: md(
    "### API guarantees (package documentation)",
    "- Functions take a type parameter `S ~[]E`, so they accept named slice types (`type IDs []int`) and return the same named type.\n- `Contains`, `Index` and `Equal` need `E comparable`. `Sort`, `Min`, `Max` and `BinarySearch` need `E cmp.Ordered` (integers, floats, strings). The `...Func` variants take a function and work for any element type.\n- Comparators for `SortFunc`, `BinarySearchFunc` and friends return an **int**: negative if `a < b`, zero if equal, positive if `a > b`. `cmp.Compare` produces exactly that.\n- `Sort` and `SortFunc` are **not stable**; `SortStableFunc` keeps equal elements in their original order.\n- `BinarySearch` requires the slice to be sorted ascending. It returns the position where the target is, or where it would be inserted, and whether it was found.\n- `Compact` removes **consecutive** duplicates, `Min` and `Max` panic on an empty slice, and in-place functions (`Sort`, `Reverse`, `Compact`, `Delete`) modify the backing array.",
    "### Implementation detail",
    "`slices.Sort` and `SortFunc` use pattern-defeating quicksort (pdqsort), which falls back to heapsort to guarantee O(n log n). Because the functions are generic, the compiler generates code specialized by element shape, avoiding the interface calls and reflection that `sort.Sort` and `sort.Slice` need.",
  ),
  deepDive: md(
    "### `slices` vs `sort`",
    "The older `sort` package (`sort.Ints`, `sort.Slice`, `sort.Sort` with `Len/Less/Swap`) still works, and its documentation now points to the `slices` functions for new code. Note the comparator shapes differ: `sort.Slice` takes `less(i, j int) bool` (indexes!), while `slices.SortFunc` takes `cmp(a, b E) int` (elements).",
    "### Multi-key sorting",
    "`cmp.Or` (Go 1.22) returns its first non-zero argument, which makes tie-breakers read naturally:",
    fence(`slices.SortFunc(people, func(a, b Person) int {
	return cmp.Or(
		cmp.Compare(a.Last, b.Last),   // primary key
		cmp.Compare(a.First, b.First), // tie-breaker
	)
})`),
    "### Iterators",
    "Since Go 1.23, `slices.Values(s)` and `slices.All(s)` return iterators, and `slices.Collect` and `slices.Sorted` build slices from them. You will meet them alongside `maps.Keys` in the map idioms lesson.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
)

type Player struct {
	Name  string
	Score int
}

func main() {
	nums := []int{5, 2, 8, 2, 9, 1}
	fmt.Println(slices.Contains(nums, 8), slices.Index(nums, 2), slices.Index(nums, 7))
	fmt.Println(slices.Min(nums), slices.Max(nums))

	sorted := slices.Clone(nums)
	slices.Sort(sorted)
	fmt.Println(sorted, nums)

	i, found := slices.BinarySearch(sorted, 8)
	fmt.Println(i, found)
	i, found = slices.BinarySearch(sorted, 3)
	fmt.Println(i, found)

	fmt.Println(slices.Compact(sorted))

	players := []Player{{"ann", 30}, {"bob", 25}, {"cid", 30}, {"dee", 10}}
	slices.SortStableFunc(players, func(a, b Player) int {
		return cmp.Compare(b.Score, a.Score)
	})
	fmt.Println(players)

	idx := slices.IndexFunc(players, func(p Player) bool {
		return strings.HasPrefix(p.Name, "b")
	})
	fmt.Println(idx, slices.Equal([]int{1, 2}, []int{1, 2}))
}`,
    expectedOutput: `true 1 -1
1 9
[1 2 2 5 8 9] [5 2 8 2 9 1]
4 true
3 false
[1 2 5 8 9]
[{ann 30} {cid 30} {bob 25} {dee 10}]
2 true`,
  },
  walkthrough: [
    { lines: [16, 18], text: "Read-only queries. `Index` returns the **first** match (index 1) or `-1` when absent. `Min` and `Max` need an ordered element type and a non-empty slice." },
    { lines: [20, 22], text: "`Clone` then `Sort`: the copy is sorted, `nums` keeps its order. Sorting in place without cloning would have reordered `nums`." },
    { lines: [24, 27], text: "`BinarySearch` on the sorted slice: 8 is at index 4. 3 is absent; the returned 3 is where it *would* be inserted to keep the order (after the two 2s)." },
    { lines: [29, 29], text: "`Compact` collapses runs of equal adjacent elements. On a sorted slice that is full de-duplication. It works in place and returns the shorter slice." },
    { lines: [31, 35], text: "`SortStableFunc` with `cmp.Compare(b.Score, a.Score)` sorts by score **descending** (arguments swapped). Stability keeps ann before cid, their original order." },
    { lines: [37, 40], text: "`IndexFunc` finds the first element matching a predicate: bob, now at index 2. `Equal` compares lengths and elements." },
  ],
  mistakes: [
    {
      title: 'A bool comparator (the sort.Slice habit)',
      wrong: `slices.SortFunc(ps, func(a, b P) bool {
	return a.Age < b.Age
})`,
      right: `slices.SortFunc(ps, func(a, b P) int {
	return cmp.Compare(a.Age, b.Age)
})`,
      explanation: md(
        "`SortFunc` wants a three-way comparator returning an int, not a less function:",
        fence(`./main.go:12:22: in call to slices.SortFunc, type func(a P, b P) bool of func(a, b P) bool {…} does not match inferred type func(a P, b P) int for func(a E, b E) int`, 'text'),
        "Use `cmp.Compare`. Avoid `a.Age - b.Age`: it reads well but can overflow for large values.",
      ),
    },
    {
      title: 'BinarySearch on an unsorted slice',
      wrong: `s := []int{9, 1, 5, 3}
i, ok := slices.BinarySearch(s, 9) // 4 false`,
      right: `slices.Sort(s)
i, ok := slices.BinarySearch(s, 9) // 3 true
// or, without sorting: slices.Index(s, 9)`,
      explanation: "Binary search assumes ascending order. On unsorted data it does not panic; it silently returns wrong answers (here: not found, even though 9 is at index 0). Sort first, or use the linear `Index`/`Contains`.",
    },
    {
      title: 'Expecting Compact to remove all duplicates',
      wrong: `s := slices.Compact([]int{1, 1, 2, 1, 3, 3})
// [1 2 1 3]: the second 1 survives`,
      right: `s := []int{1, 1, 2, 1, 3, 3}
slices.Sort(s)
s = slices.Compact(s) // [1 2 3]`,
      explanation: "`Compact` only collapses **adjacent** equal elements, like Unix `uniq`. Sort first for full de-duplication (or use a map when order must be preserved). Always use its return value; the length changes.",
    },
    {
      title: 'Sorting a slice the caller still needs in its original order',
      wrong: `func median(xs []float64) float64 {
	slices.Sort(xs) // reorders the caller's data!
	return xs[len(xs)/2]
}`,
      right: `func median(xs []float64) float64 {
	s := slices.Clone(xs)
	slices.Sort(s)
	return s[len(s)/2]
}`,
      explanation: "A slice parameter shares its backing array with the caller, so sorting it is visible outside. Either clone, or document clearly that the function sorts its argument.",
    },
  ],
  bestPractices: [
    "Prefer `slices.Contains`, `Index`, `Equal`, `Max` and friends over hand-written loops; the intent is clearer and they are well tested.",
    "Write comparators with `cmp.Compare` and chain tie-breakers with `cmp.Or`.",
    "Use `SortStableFunc` when equal elements must keep their relative order (for example, a second sort by a different key).",
    "Know which functions mutate (`Sort`, `Reverse`, `Compact`, `Delete`, `Insert`) and `Clone` first when the input must stay intact.",
    "Use the result of functions that return a slice (`Compact`, `Delete`, `Insert`); the length may have changed.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	s := []int{3, 1, 3, 3, 2, 2}
	fmt.Println(slices.Compact(slices.Clone(s)))
	slices.Sort(s)
	fmt.Println(slices.Compact(s))
	i, ok := slices.BinarySearch([]int{10, 20, 30}, 25)
	fmt.Println(i, ok)
}`,
      answer: `[3 1 3 2]
[1 2 3]
2 false`,
      explanation: "On the unsorted clone, only adjacent runs collapse: `3 1 3 3 2 2` → `3 1 3 2`. After sorting, compaction removes every duplicate. 25 is absent from `[10 20 30]`; it would be inserted at index 2.",
    },
    {
      kind: 'mcq',
      prompt: 'Which comparator sorts `[]string` by length, shortest first, with ties in alphabetical order?',
      options: [
        '`func(a, b string) bool { return len(a) < len(b) }`',
        '`func(a, b string) int { return cmp.Or(cmp.Compare(len(a), len(b)), cmp.Compare(a, b)) }`',
        '`func(a, b string) int { return cmp.Compare(a, b) }`',
        '`func(a, b string) int { return cmp.Or(cmp.Compare(a, b), cmp.Compare(len(a), len(b))) }`',
      ],
      answer: 1,
      explanation: "`cmp.Or` returns the first non-zero comparison, so length decides first and the string comparison only breaks ties. The first option has the wrong signature; the last puts the keys in the wrong order.",
    },
    {
      kind: 'findbug',
      prompt: '`Top3` should return the three highest scores without disturbing the caller. Callers report their slice gets reordered. Click the line to fix.',
      code: `func Top3(scores []int) []int {
	s := scores
	slices.Sort(s)
	slices.Reverse(s)
	if len(s) > 3 {
		s = s[:3]
	}
	return s
}`,
      bugLines: [2],
      explanation: "`s := scores` copies only the header; both share one backing array, so `Sort` and `Reverse` reorder the caller's data. Use `s := slices.Clone(scores)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `slices.Contains(ids, \"42\")` fail to compile when `ids` is a `[]int`?',
      options: [
        'Contains only works on []string',
        'The function is generic: S ~[]E fixes E to int, so the value argument must be an int',
        'Contains needs a sorted slice',
        'You must call slices.Contains[int] explicitly',
      ],
      answer: 1,
      explanation: "Type inference determines `E = int` from the slice, and `\"42\"` is not an `int`. Generic functions move this class of mistake from run time to compile time.",
    },
  ],
  exercises: [
    {
      id: 'l2-slices-package-ex1',
      title: 'Leaderboard',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `TopNames(ps []Player, n int) []string` returning the names of the `n` best players: highest `Score` first, ties broken by `Name` alphabetically. If there are fewer than `n` players, return all of them.",
        "The caller's slice must **not** be reordered: the test checks it. Use `slices.Clone`, `slices.SortFunc`, `cmp.Compare` and `cmp.Or`.",
      ),
      starter: `package main

import (
	"fmt"
)

type Player struct {
	Name  string
	Score int
}

// TopNames returns the names of the n best players.
func TopNames(ps []Player, n int) []string {
	// TODO: clone, sort by score desc then name asc, take the first n names.
	return nil
}

func main() {
	ps := []Player{{"cid", 30}, {"ann", 25}, {"bob", 30}}
	fmt.Println(TopNames(ps, 2))
}`,
      solution: `package main

import (
	"cmp"
	"fmt"
	"slices"
)

type Player struct {
	Name  string
	Score int
}

// TopNames returns the names of the n best players.
func TopNames(ps []Player, n int) []string {
	s := slices.Clone(ps)
	slices.SortFunc(s, func(a, b Player) int {
		return cmp.Or(
			cmp.Compare(b.Score, a.Score),
			cmp.Compare(a.Name, b.Name),
		)
	})
	n = min(n, len(s))
	names := make([]string, 0, n)
	for _, p := range s[:n] {
		names = append(names, p.Name)
	}
	return names
}

func main() {
	ps := []Player{{"cid", 30}, {"ann", 25}, {"bob", 30}}
	fmt.Println(TopNames(ps, 2))
}`,
      hints: [
        "Start with `s := slices.Clone(ps)` so sorting cannot touch the caller's slice.",
        "Descending by score: `cmp.Compare(b.Score, a.Score)`. Combine with the name comparison using `cmp.Or(...)`.",
        "Clamp with the built-in `min(n, len(s))`, then collect `s[:n]` names.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestTopNames(t *testing.T) {
	ps := []Player{{"cid", 30}, {"ann", 25}, {"bob", 30}, {"dee", 40}}
	orig := slices.Clone(ps)
	got := TopNames(ps, 3)
	if want := []string{"dee", "bob", "cid"}; !slices.Equal(got, want) {
		t.Fatalf("TopNames(ps, 3) = %v, want %v", got, want)
	}
	if !slices.Equal(ps, orig) {
		t.Fatalf("caller's slice was reordered: %v", ps)
	}
	if got := TopNames(ps, 10); len(got) != 4 {
		t.Fatalf("TopNames(ps, 10) = %v, want all 4 players", got)
	}
	if got := TopNames(nil, 2); len(got) != 0 {
		t.Fatalf("TopNames(nil, 2) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestTopNames` passes.',
    },
  ],
  summary: [
    'Package slices (Go 1.21) provides generic, type-checked helpers for any slice type.',
    'Contains, Index, IndexFunc, Equal, Min and Max only read; Sort, Reverse, Compact and Delete modify in place.',
    'Comparators return an int; build them with cmp.Compare and cmp.Or.',
    'BinarySearch needs sorted input and returns (position, found).',
    'Clone first when the caller must keep its original order.',
  ],
  furtherReading: [
    { title: 'Package slices', url: 'https://pkg.go.dev/slices', kind: 'package' },
    { title: 'Package cmp', url: 'https://pkg.go.dev/cmp', kind: 'package' },
    { title: 'Go 1.21 release notes', url: 'https://go.dev/doc/go1.21', kind: 'official' },
    { title: 'Robust generic functions on slices', url: 'https://go.dev/blog/generic-slice-functions', kind: 'blog' },
  ],
  thinking: {
    model: 'The `slices` functions fall into two piles: readers (Contains, Index, Equal, Min, Max) that never touch your data, and rearrangers (Sort, Reverse, Compact, Delete) that change the backing array in place. Before calling one, know which pile it is in and who else shares that array.',
    questions: [
      'Does this function only read, or does it rearrange in place?',
      'Does anyone else still need the original order or contents?',
      'Does the function have a precondition, such as sorted input for BinarySearch or adjacent duplicates for Compact?',
      'Is a plain loop clearer for this particular case?',
    ],
    approach: [
      'Classify the call as a reader or a rearranger.',
      'For rearrangers, clone first if the caller must keep the original.',
      'Write comparators that return an int with `cmp.Compare`, and chain tie-breakers with `cmp.Or`.',
      'Check preconditions: sort before BinarySearch, sort before Compact if you want all duplicates gone.',
    ],
    rulesOfThumb: [
      'Use the returned slice from Compact, Delete and Insert; the length changes.',
      'Use SortStableFunc when equal elements must keep their order.',
      'A loop is fine when it is clearer; the package is a convenience, not a rule.',
    ],
    misconceptions: [
      {
        myth: '`slices.Compact` removes all duplicates.',
        reality: 'It removes only consecutive duplicates; sort first to remove all of them.',
      },
    ],
    models: ['where-is-the-state', 'boundaries-and-contracts'],
  },
}
