import type { Lesson } from '../../../types/content.ts'
import type { ExecFrame } from '../../../types/viz.ts'
import { fence, md } from './md-l3c.ts'

const traceCode = `package main

import (
	"fmt"
	"iter"
)

func Countdown(n int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := n; i > 0; i-- {
			if !yield(i) {
				return
			}
		}
	}
}

func main() {
	for v := range Countdown(3) {
		if v == 2 {
			break
		}
		fmt.Println(v)
	}
	fmt.Println("done")
}`

const mainF: ExecFrame = { func: 'main', vars: [] }
const iterF = (i: string, changed = false): ExecFrame => ({ func: 'Countdown(3) iterator', vars: [
  { name: 'n', type: 'int', value: '3' },
  { name: 'i', type: 'int', value: i, changed },
] })
const bodyF = (v: string): ExecFrame => ({ func: 'loop body as yield', vars: [{ name: 'v', type: 'int', value: v, changed: true }] })

export const lesson: Lesson = {
  id: 'l3-iterators',
  moduleId: 'l3-m20-generic-functions-types',
  title: 'Iterators: iter.Seq and range-over-func',
  minutes: 16,
  objectives: [
    'Explain the push-iterator protocol: a function that calls yield for each value and stops when yield returns false',
    'Range over functions (Go 1.23) and know how break and return inside the loop body reach the iterator',
    'Write iter.Seq and iter.Seq2 iterators and generic iterator adapters such as Filter and Take',
    'Use the standard iterator helpers: slices.All, slices.Values, slices.Collect, slices.Sorted, maps.Keys, maps.All',
    'Know when to reach for iter.Pull',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Before Go 1.23, every collection invented its own way to be walked: `Next()`/`Value()` pairs (`bufio.Scanner`, `sql.Rows`), callbacks (`filepath.Walk`, `sync.Map.Range`), or \"return a slice of everything\". None of them worked with `for ... range`, and returning a slice meant allocating it even when the caller only wanted the first item.",
    "Go 1.23 made `range` accept **functions** of three shapes, and the `iter` package (also Go 1.23) names the two common ones:",
    fence(`type Seq[V any] func(yield func(V) bool)
type Seq2[K, V any] func(yield func(K, V) bool)`),
    "An iterator is a function that **pushes** values by calling `yield` once per value. `yield` returns `false` when the consumer wants to stop (the loop hit `break` or `return`), and the iterator must then return promptly. That is the whole protocol. Because `Seq` is a generic type, you can write adapters such as `Filter[V any](seq iter.Seq[V], ...)` once and use them for every element type.",
  ),
  analogy: md(
    "A push iterator is a conveyor belt run by the producer. The producer places one item at a time on the belt (`yield(v)`), and after each item asks \"want another?\". The `for` loop at the end of the belt answers yes by finishing its body, or no with `break`. A polite producer stops the belt the moment it hears no; a rude one keeps loading items, and Go halts the program with a panic.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'range over a function: the loop body becomes yield',
        code: traceCode,
        steps: [
          {
            line: 19,
            note: "`Countdown(3)` returns a closure of type `iter.Seq[int]`. The compiler turns the loop body into a function `yield(v int) bool` and calls the iterator with it.",
            frames: [mainF],
          },
          {
            line: 11,
            note: 'The iterator runs its own loop. It is `i = 3`, so it calls `yield(3)`.',
            frames: [mainF, iterF('3', true)],
          },
          {
            line: 23,
            note: "Inside `yield`, the loop body runs with `v = 3`: the `if` is false, so it prints 3. Note the stack: the loop body runs **on top of** the iterator's frame.",
            frames: [mainF, iterF('3'), bodyF('3')],
            output: '3\n',
          },
          {
            line: 11,
            note: "The body finished normally, so `yield` returned `true`. The iterator continues: `i = 2`, call `yield(2)`.",
            frames: [mainF, iterF('2', true)],
            output: '3\n',
          },
          {
            line: 21,
            note: "`v == 2`, so the body executes `break`. In a range-over-func loop, `break` makes `yield` return `false`.",
            frames: [mainF, iterF('2'), bodyF('2')],
            output: '3\n',
          },
          {
            line: 12,
            note: "The iterator sees `false` and returns without calling `yield` again. Calling it again here would panic at run time.",
            frames: [mainF, iterF('2')],
            output: '3\n',
          },
          {
            line: 25,
            note: 'The iterator returned, so the `for` statement is complete. Prints `done`.',
            frames: [mainF],
            output: '3\ndone\n',
          },
        ],
      },
    },
    caption: md(
      "Frame names are descriptive; in a real stack trace the loop body appears as a compiler-generated function such as `main.main-range1` and the iterator as `main.Countdown.func1`. The exact rewriting is a gc implementation detail; the order of calls shown is what the spec requires.",
    ),
  },
  internals: md(
    "### Spec: range over functions (Go 1.23)",
    "- `for x := range f` is allowed when `f` has type `func(func() bool)`, `func(func(V) bool)` or `func(func(K, V) bool)`. The loop variables receive the values passed to `yield`.\n- The loop body is executed once per call of `yield`. If the body finishes normally or hits `continue`, `yield` returns `true`. If the body exits the loop (`break`, `return`, `goto` out, or a labeled `break`/`continue` of an outer loop), `yield` returns `false`, and after the iterator returns, control continues at the target of that jump.\n- If the body panics, `yield` does not return at all: the panic unwinds through the iterator (running its deferred calls). An iterator that recovers that panic and carries on makes the runtime panic again.\n- If the iterator calls `yield` again after it returned `false`, or after the loop has ended, the program panics.\n- As with all loops since Go 1.22, each iteration has fresh loop variables.",
    "### Library conventions",
    "- `iter.Seq[V]` and `iter.Seq2[K, V]` are ordinary generic function types; any function of that shape is an iterator.\n- By convention, functions that return iterators are named `All`, `Keys`, `Values`, `Backward`, or after what they produce (`strings.Lines`, `strings.SplitSeq`, both Go 1.24).\n- An iterator may be **single-use** (`strings.Lines` documents this) or re-runnable (`slices.Values`). Each documents which.\n- Map iteration order is unspecified, so `maps.Keys(m)` yields keys in random order. Use `slices.Sorted(maps.Keys(m))` for stable output.",
    "### gc implementation detail",
    "The compiler rewrites the loop body into a closure and adds hidden state that tracks whether the loop has exited, which is how it detects a misbehaving iterator and how a `return` inside the body returns from the enclosing function. Simple iterators are often fully inlined, so range-over-func can cost about the same as a hand-written loop, but that depends on inlining decisions and is not guaranteed.",
  ),
  deepDive: md(
    "### Pull iterators",
    "Push iterators are easy to write but control stays with the producer. When you need to step through **two** sequences in lockstep, or hand out values one at a time, convert with `iter.Pull`:",
    fence(`next, stop := iter.Pull(slices.Values([]string{"a", "b", "c"}))
defer stop()
v1, ok1 := next() // "a", true
v2, ok2 := next() // "b", true`),
    "`iter.Pull` runs the push iterator on a separate coroutine-like goroutine under the hood, so it costs more than a plain range loop. Always call `stop` (with `defer`) if you may abandon the sequence early, so the iterator can clean up.",
    "### Iterators that need cleanup",
    "Because the iterator holds control for the whole loop, it can use `defer` for cleanup (closing a file, releasing a lock) and that cleanup runs whether the consumer finished or broke early. That is a big ergonomic advantage over `Next()`/`Close()` APIs.",
    "### Generics make adapters reusable",
    fence(`func Map[V, W any](seq iter.Seq[V], f func(V) W) iter.Seq[W] {
	return func(yield func(W) bool) {
		for v := range seq {
			if !yield(f(v)) {
				return
			}
		}
	}
}`),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"iter"
	"maps"
	"slices"
)

// Countdown returns an iterator over n, n-1, ..., 1.
func Countdown(n int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := n; i > 0; i-- {
			if !yield(i) {
				return
			}
		}
	}
}

// Filter adapts any sequence into a filtered one.
func Filter[V any](seq iter.Seq[V], keep func(V) bool) iter.Seq[V] {
	return func(yield func(V) bool) {
		for v := range seq {
			if keep(v) && !yield(v) {
				return
			}
		}
	}
}

func main() {
	for n := range Countdown(3) {
		fmt.Println("tick", n)
	}

	for n := range Countdown(10) {
		if n < 9 {
			break
		}
		fmt.Println("top", n)
	}

	even := Filter(Countdown(10), func(n int) bool { return n%2 == 0 })
	fmt.Println(slices.Collect(even))

	ages := map[string]int{"bo": 31, "al": 25, "cy": 40}
	fmt.Println(slices.Sorted(maps.Keys(ages)))

	for i, s := range slices.All([]string{"x", "y"}) {
		fmt.Println(i, s)
	}
}`,
    expectedOutput: `tick 3
tick 2
tick 1
top 10
top 9
[10 8 6 4 2]
[al bo cy]
0 x
1 y`,
  },
  walkthrough: [
    { lines: [10, 19], text: "`Countdown` returns an `iter.Seq[int]`: a closure over `n` that calls `yield` for each value and returns as soon as `yield` reports `false`. Nothing runs until someone ranges over it." },
    { lines: [21, 30], text: "`Filter` is a generic adapter. It ranges over the input `seq` and re-yields matching values. If its own consumer stops, it `return`s, which ends its inner `range` loop, which in turn makes the inner `yield` return `false` to the upstream iterator. Stopping propagates through the whole chain." },
    { lines: [33, 35], text: "Range over a function: three ticks, no slice allocated." },
    { lines: [37, 42], text: "`break` after two values. The iterator sees `yield` return `false` and stops, so the remaining 8 numbers are never produced." },
    { lines: [44, 45], text: "`slices.Collect` drains any `iter.Seq` into a slice. Combined with `Filter`, the even numbers from 10 down to 2." },
    { lines: [47, 48], text: "`maps.Keys` yields keys in unspecified order; `slices.Sorted` collects and sorts them, so the output is deterministic." },
    { lines: [50, 52], text: "`slices.All` returns an `iter.Seq2[int, string]`, so the loop gets two variables, like ranging over the slice directly." },
  ],
  mistakes: [
    {
      title: 'Ignoring yield\'s result',
      wrong: `func Count(n int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := range n {
			yield(i)
		}
	}
}

for v := range Count(5) {
	if v == 1 {
		break
	}
}`,
      right: `func Count(n int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := range n {
			if !yield(i) {
				return
			}
		}
	}
}`,
      explanation: md(
        "After `break`, `yield` returns `false`; calling it again is a protocol violation that the runtime detects:",
        fence(`panic: runtime error: range function continued iteration after function for loop body returned false`, 'text'),
        "Every call to `yield` must check the result and return when it is `false`.",
      ),
    },
    {
      title: 'Wrong function shape for range',
      wrong: `func Each(yield func(int)) {
	yield(1)
}

for v := range Each {
	fmt.Println(v)
}`,
      right: `func Each(yield func(int) bool) {
	yield(1)
}`,
      explanation: md(
        "`yield` must return `bool`, so the iterator can learn that the loop stopped:",
        fence(`./main.go:10:17: cannot range over Each (value of type func(yield func(int))): func must be func(yield func(...) bool): yield func does not return bool`, 'text'),
      ),
    },
    {
      title: 'Reusing a single-use iterator',
      wrong: `lines := strings.Lines("a\\nb\\n")
for l := range lines {
	fmt.Print(l)
}
n := 0
for range lines { // yields nothing the second time
	n++
}`,
      right: `text := "a\\nb\\n"
for l := range strings.Lines(text) {
	fmt.Print(l)
}
n := 0
for range strings.Lines(text) {
	n++
}`,
      explanation: "`strings.Lines` documents that it returns a single-use iterator; the second loop runs zero times (`n` stays 0, no error). Call the function again to get a fresh iterator, or collect into a slice if you need the values twice.",
    },
    {
      title: 'Expecting map-based iterators to have an order',
      wrong: `fmt.Println(slices.Collect(maps.Keys(ages)))`,
      right: `fmt.Println(slices.Sorted(maps.Keys(ages)))`,
      explanation: "`maps.Keys` and `maps.All` follow map iteration order, which is unspecified and varies between runs. Sort the result when order matters (output, tests, hashing).",
    },
  ],
  bestPractices: [
    "Always write `if !yield(v) { return }`; never call `yield` after it returned `false`.",
    "Return `iter.Seq[V]` / `iter.Seq2[K, V]` from methods named `All`, `Keys`, `Values` or after what they produce, and document whether the iterator is single-use.",
    "Prefer iterators over returning slices when callers may stop early or the sequence is large; prefer slices when callers need random access or multiple passes.",
    "Use the standard helpers (`slices.Collect`, `slices.Sorted`, `maps.Keys`, `maps.Collect`) instead of hand-written drain loops.",
    "Use `iter.Pull` only when you truly need pull-style stepping, and always `defer stop()`.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'An iterator with logging. Predict the output.',
      code: `package main

import (
	"fmt"
	"iter"
)

func Nums() iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := 1; i <= 4; i++ {
			fmt.Println("yield", i)
			if !yield(i) {
				fmt.Println("stopped")
				return
			}
		}
		fmt.Println("exhausted")
	}
}

func main() {
	for n := range Nums() {
		if n == 2 {
			break
		}
		fmt.Println("got", n)
	}
}`,
      answer: `yield 1
got 1
yield 2
stopped`,
      explanation: "The loop body runs inside each `yield` call. On `n == 2` the body breaks, `yield(2)` returns `false`, and the iterator prints `stopped` and returns. `exhausted` is never reached.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the type of `iter.Seq2[string, int]`?',
      options: [
        '`func() (string, int, bool)`',
        '`func(yield func(string, int) bool)`',
        '`chan struct{ K string; V int }`',
        '`interface{ Next() (string, int, bool) }`',
      ],
      answer: 1,
      explanation: "`Seq2[K, V]` is defined as `func(yield func(K, V) bool)`. The pull-style `func() (K, V, bool)` is what `iter.Pull2` returns.",
    },
    {
      kind: 'findbug',
      prompt: 'Breaking out of a loop over `Evens` panics. Click the buggy line.',
      code: `func Evens(limit int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := 0; i < limit; i += 2 {
			ok := yield(i)
			fmt.Println("yielded", i, ok)
		}
	}
}`,
      bugLines: [4, 5],
      explanation: "The result of `yield` is stored but never acted on, so the loop keeps calling `yield` after the consumer has stopped, and the runtime panics with `range function continued iteration after function for loop body returned false`. Add `if !ok { return }`.",
    },
    {
      kind: 'mcq',
      prompt: 'Inside `for v := range seq { ... return err }`, what happens when the body executes `return err`?',
      options: [
        'Only the yield function returns; the loop continues',
        '`yield` returns false, the iterator returns, and then the enclosing function returns err',
        'The iterator is killed immediately without running its deferred calls',
        'It is a compile error to return from a range-over-func loop',
      ],
      answer: 1,
      explanation: "The compiler records the pending return, makes `yield` return `false`, lets the iterator finish (including its deferred cleanup), and then performs the return from the enclosing function.",
    },
  ],
  exercises: [
    {
      id: 'l3-iterators-ex1',
      title: 'Set.All and a Take adapter',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Give the generic set an iterator method and write a generic adapter:",
        fence(`type Set[T comparable] map[T]struct{}

// All yields every element of s (in any order).
func (s Set[T]) All() iter.Seq[T]

// Take yields at most the first n values of seq, then stops seq.
func Take[V any](seq iter.Seq[V], n int) iter.Seq[V]`),
        "Both must honor the protocol: stop as soon as `yield` returns `false`. `Take` must also stop pulling from `seq` once it has produced `n` values (the tests count how many values the upstream produced), and `Take(seq, 0)` yields nothing.",
      ),
      starter: `package main

import (
	"fmt"
	"iter"
	"slices"
)

type Set[T comparable] map[T]struct{}

func (s Set[T]) All() iter.Seq[T] {
	return func(yield func(T) bool) {
		// TODO: yield each key of s
	}
}

func Take[V any](seq iter.Seq[V], n int) iter.Seq[V] {
	return func(yield func(V) bool) {
		// TODO: yield at most n values from seq
	}
}

func main() {
	s := Set[string]{"go": {}, "zig": {}, "c": {}}
	fmt.Println(slices.Sorted(s.All()))
	fmt.Println(slices.Collect(Take(slices.Values([]int{1, 2, 3, 4}), 2)))
}`,
      solution: `package main

import (
	"fmt"
	"iter"
	"slices"
)

type Set[T comparable] map[T]struct{}

func (s Set[T]) All() iter.Seq[T] {
	return func(yield func(T) bool) {
		for v := range s {
			if !yield(v) {
				return
			}
		}
	}
}

func Take[V any](seq iter.Seq[V], n int) iter.Seq[V] {
	return func(yield func(V) bool) {
		if n <= 0 {
			return
		}
		i := 0
		for v := range seq {
			if !yield(v) {
				return
			}
			i++
			if i == n {
				return
			}
		}
	}
}

func main() {
	s := Set[string]{"go": {}, "zig": {}, "c": {}}
	fmt.Println(slices.Sorted(s.All()))
	fmt.Println(slices.Collect(Take(slices.Values([]int{1, 2, 3, 4}), 2)))
}`,
      hints: [
        "`All` is a `for v := range s` loop over the map keys, with the usual `if !yield(v) { return }`.",
        "In `Take`, range over `seq` and count. Returning from inside that `range` loop is how you tell `seq` to stop.",
        "Check the count **after** yielding the n-th value and return right away; if you wait for the next value, the upstream will already have produced one value too many.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"iter"
	"slices"
	"testing"
)

func counting(n int, produced *int) iter.Seq[int] {
	return func(yield func(int) bool) {
		for i := range n {
			*produced++
			if !yield(i) {
				return
			}
		}
	}
}

func TestAll(t *testing.T) {
	s := Set[int]{3: {}, 1: {}, 2: {}}
	got := slices.Sorted(s.All())
	if !slices.Equal(got, []int{1, 2, 3}) {
		t.Fatalf("Sorted(All) = %v, want [1 2 3]", got)
	}
	n := 0
	for range s.All() {
		n++
		break
	}
	if n != 1 {
		t.Fatalf("break after first element ran body %d times", n)
	}
}

func TestTake(t *testing.T) {
	produced := 0
	got := slices.Collect(Take(counting(100, &produced), 3))
	if !slices.Equal(got, []int{0, 1, 2}) {
		t.Fatalf("Take 3 = %v, want [0 1 2]", got)
	}
	if produced != 3 {
		t.Fatalf("upstream produced %d values, want 3", produced)
	}
	if got := slices.Collect(Take(counting(2, new(int)), 5)); !slices.Equal(got, []int{0, 1}) {
		t.Fatalf("Take 5 of 2 = %v, want [0 1]", got)
	}
	produced = 0
	if got := slices.Collect(Take(counting(10, &produced), 0)); len(got) != 0 || produced != 0 {
		t.Fatalf("Take 0 = %v (upstream produced %d), want nothing", got, produced)
	}
}

func TestTakeBreak(t *testing.T) {
	n := 0
	for v := range Take(counting(10, new(int)), 5) {
		if v == 1 {
			break
		}
		n++
	}
	if n != 1 {
		t.Fatalf("body ran %d times before break, want 1", n)
	}
}`,
      },
      expectedOutputDescription: 'All tests pass, with no "continued iteration" panic; `main` prints `[c go zig]` and `[1 2]`.',
    },
  ],
  summary: [
    'An iterator is a function that pushes values to yield; iter.Seq[V] and iter.Seq2[K, V] name the shapes (Go 1.23).',
    'for v := range f runs the loop body as yield; break or return makes yield return false.',
    'Iterators must stop when yield returns false, or the program panics.',
    'Generic adapters like Filter and Take work for every element type and propagate stopping upstream.',
    'slices.Collect, slices.Sorted, slices.All, maps.Keys and maps.All connect iterators to slices and maps.',
    'iter.Pull converts a push iterator to next/stop when you need to step manually.',
  ],
  furtherReading: [
    { title: 'Go blog: Range Over Function Types', url: 'https://go.dev/blog/range-functions', kind: 'blog' },
    { title: 'Package iter', url: 'https://pkg.go.dev/iter', kind: 'package' },
    { title: 'Language spec: For statements with range clause', url: 'https://go.dev/ref/spec#For_range', kind: 'spec' },
    { title: 'Go 1.23 release notes', url: 'https://go.dev/doc/go1.23', kind: 'official' },
  ],
  glossary: ['iterator', 'range', 'closure', 'type-parameter', 'function-value', 'for-loop'],
  thinking: {
    model:
      'A push iterator inverts the usual loop: instead of the loop asking for the next value, the iterator **pushes** each value into `yield`, and the loop body *is* `yield`. When the body breaks or returns, `yield` returns false, and a correct iterator stops at once and cleans up.',
    questions: [
      'Who drives this loop: the iterator (push, `iter.Seq`) or the caller (pull, `iter.Pull`)?',
      'Does every `yield` call check the result and stop when it is false?',
      'Can this sequence be ranged over twice, or is it single-use (a stream, a file)?',
      'Is the order defined (slice) or not (map)?',
      'Does the iterator hold a resource that must be released when the loop stops early?',
    ],
    approach: [
      'Write the iterator as `func(yield func(V) bool)` and return it from a method like `All()`.',
      'After every `yield`, `if !yield(v) { return }`, with cleanup in a `defer` so an early exit still releases it.',
      'Build adapters (Filter, Take) that pass stopping upstream by returning when their own `yield` returns false.',
      'Connect to slices and maps with `slices.Collect`, `slices.Sorted`, `maps.Keys` rather than hand loops.',
      'Test with a loop that breaks after the first value to prove early exit works.',
    ],
    rulesOfThumb: [
      'Ignoring `yield`\'s result is a bug that panics at run time; always check it.',
      'Prefer push iterators; use `iter.Pull` only when you must step two sequences in lockstep, and always call `stop`.',
      'Sort map keys with `slices.Sorted(maps.Keys(m))` when output order matters.',
    ],
    misconceptions: [
      {
        myth: 'An iterator function returns a list of values.',
        reality: 'It returns nothing; it calls `yield` once per value, so nothing is materialised unless you collect it.',
      },
    ],
    models: ['run-it-in-your-head', 'one-owner-per-resource', 'predict-then-check'],
  },
}
