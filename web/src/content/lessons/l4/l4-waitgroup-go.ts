import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-waitgroup-go',
  moduleId: 'l4-m20-waitgroup',
  title: 'WaitGroup.Go',
  minutes: 8,
  objectives: [
    'Start counted goroutines with `wg.Go(f)` (Go 1.25+)',
    'Explain which WaitGroup bugs `Go` makes impossible, and the rule it still has',
    'Modernize old code with the `waitgroupgo` fixer in `go fix`',
    'Know what happens when `f` panics',
  ],
  skills: ['concurrency'],
  intro: md(
    "The previous lesson's pattern, `wg.Add(1)` then `go func() { defer wg.Done(); ... }()`, is so common that Go 1.25 added a method for it: `wg.Go(f)` runs `f` in a new goroutine and counts it in the WaitGroup, decrementing the count when `f` returns.",
    "It is not just shorter. The two classic bugs, `Add` called inside the goroutine and a forgotten or doubled `Done`, can't be written with `Go`, because you never call `Add` or `Done` yourself. New code targeting Go 1.25 or later should use it, and `go fix` can convert old code automatically.",
  ),
  analogy: md(
    "Instead of the tour guide counting each person out and trusting them to check back in, the guide hands each person a wristband at the door that automatically checks them in when they return. Nobody can forget to check in, and nobody can leave uncounted.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 3 } },
    caption: md(
      "**Conceptual simulation** (not real execution). Turn on **WaitGroup fix** to see the Add/Done version: `wg.Add(1)` before each `go`, `defer wg.Done()` in each worker, `wg.Wait()` in main. `wg.Go(func() { worker(i) })` produces exactly the same timeline: the Add happens in main before the goroutine starts, and the Done happens when the function returns.",
    ),
  },
  internals: md(
    "### What it does",
    "In Go 1.27 the implementation is, in essence:",
    fence(`func (wg *WaitGroup) Go(f func()) {
	wg.Add(1)
	go func() {
		defer func() {
			if x := recover(); x != nil {
				panic(x) // re-panic without calling Done
			}
			wg.Done()
		}()
		f()
	}()
}`),
    "`Add(1)` runs in the **caller's** goroutine, before the new goroutine exists, so the \"Add before go\" rule is satisfied by construction.",
    "### The rule that remains (sync docs)",
    "If the WaitGroup is **empty**, `Go` must happen before `Wait`. In practice, start tasks before calling `Wait`. If the group is **not empty**, `Go` may be called at any time, so a running task may start more tasks with `wg.Go` (useful for tree walks and crawlers). To reuse a WaitGroup for an independent batch, new `Go` calls must come after all previous `Wait` calls have returned. The return from `f` synchronizes before the return of the `Wait` it unblocks.",
    "### Panics",
    "The docs say `f` must not panic. If it does, the goroutine re-panics **without** calling `Done`. That is deliberate: an unrecovered panic in any goroutine crashes the program, and calling `Done` first could let `Wait` return and `main` exit cleanly before the crash is reported, hiding the failure. If a task can panic and you want an error instead, `recover` inside `f`.",
    "### Modernizing: go fix",
    "`go fix` ships a **waitgroupgo** fixer (named `waitgroup` before Go 1.27, renamed to avoid confusion with vet's waitgroup analyzer). Recorded output of `go fix -diff .` with Go 1.27 on a module that declares `go 1.27`:",
    fence(`@@ -8,11 +8,9 @@
 func main() {
 	var wg sync.WaitGroup
 	for i := range 3 {
-		wg.Add(1)
-		go func() {
-			defer wg.Done()
+		wg.Go(func() {
 			fmt.Println("task", i)
-		}()
+		})
 	}
 	wg.Wait()
 }`, 'diff'),
    "With `go 1.24` in `go.mod` the same command proposes nothing, because `WaitGroup.Go` doesn't exist for that language version. Run `go fix ./...` without `-diff` to apply the edits.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"sync"
)

type node struct {
	name     string
	children []*node
}

func main() {
	var wg sync.WaitGroup

	// The everyday case: one call replaces Add(1) + go + defer Done().
	files := []string{"a.txt", "bb.txt", "ccc.txt"}
	sizes := make([]int, len(files))
	for i, name := range files {
		wg.Go(func() {
			sizes[i] = len(name)
		})
	}
	wg.Wait()
	fmt.Println(sizes)

	// Tasks may start more tasks while the group is not empty.
	root := &node{"root", []*node{
		{"docs", []*node{{"intro", nil}, {"faq", nil}}},
		{"src", []*node{{"main", nil}}},
	}}
	var mu sync.Mutex
	var seen []string
	var visit func(n *node)
	visit = func(n *node) {
		mu.Lock()
		seen = append(seen, n.name)
		mu.Unlock()
		for _, c := range n.children {
			wg.Go(func() { visit(c) })
		}
	}
	wg.Go(func() { visit(root) })
	wg.Wait()
	slices.Sort(seen)
	fmt.Println(len(seen), seen)
}`,
    expectedOutput: `[5 6 7]
6 [docs faq intro main root src]`,
  },
  walkthrough: [
    { lines: [17, 26], text: "Each `wg.Go` counts one task and starts it. The closure captures this iteration's `i` and `name`. No `Add`, no `Done`, nothing to get wrong. Each task writes its own slot, and `Wait` makes the writes visible." },
    { lines: [35, 43], text: "`visit` records a node and starts one task per child **from inside a running task**. That's allowed: the group is non-empty (the current task hasn't returned yet), so `Wait` can't have finished." },
    { lines: [44, 45], text: "Start the root task, then wait. `Wait` returns only once the root and every descendant task have returned, however deep the tree." },
    { lines: [46, 47], text: "Tasks append to `seen` under a mutex, in a nondeterministic order. Sorting makes the output stable: all 6 nodes were visited." },
  ],
  mistakes: [
    {
      title: 'Passing the result of a call instead of a function',
      wrong: `for i := range 3 {
	wg.Go(worker(i)) // calls worker now, in this goroutine
}`,
      right: `for i := range 3 {
	wg.Go(func() { worker(i) })
}`,
      explanation: md(
        "`Go` takes a `func()`. `worker(i)` *calls* `worker` immediately; if it returns nothing, the compiler stops you:",
        fence(`./main.go:13:9: worker(i) (no value) used as value`, 'text'),
        "If `worker` happened to return a `func()`, it would compile and run the setup synchronously, which is worse. Wrap the call in a closure.",
      ),
    },
    {
      title: 'Calling Done inside a Go task',
      wrong: `wg.Go(func() {
	defer wg.Done() // left over from the old pattern
	work()
})`,
      right: `wg.Go(func() {
	work()
})`,
      explanation: md(
        "`Go` already calls `Done` when the function returns, so the counter is decremented twice:",
        fence(`panic: sync: negative WaitGroup counter`, 'text'),
        "When converting by hand, delete both the `Add(1)` and the `defer wg.Done()`, or let `go fix` do it.",
      ),
    },
    {
      title: 'Starting the first task after Wait has begun',
      wrong: `var wg sync.WaitGroup
go func() {
	wg.Go(task) // may run after Wait already saw an empty group
}()
wg.Wait()`,
      right: `var wg sync.WaitGroup
wg.Go(task) // start tasks, then wait
wg.Wait()`,
      explanation: "If the group is empty, `Go` must happen before `Wait`. Here nothing orders the two, so `Wait` may return immediately and the task runs unwaited, the same bug as `Add` inside a goroutine, moved one level out.",
    },
  ],
  bestPractices: [
    "In modules with `go 1.25` or later, write `wg.Go(func() { ... })` instead of Add/go/Done.",
    "Run `go fix -diff ./...` to see the waitgroupgo rewrites, then `go fix ./...` to apply them.",
    "Start tasks before `Wait`; tasks may start more tasks while the group is non-empty.",
    "Keep `f` panic-free; recover inside it if you need to turn a panic into an error.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

func main() {
	var wg sync.WaitGroup
	var n atomic.Int64
	for range 3 {
		wg.Go(func() {
			n.Add(1)
			wg.Go(func() { n.Add(10) })
		})
	}
	wg.Wait()
	fmt.Println(n.Load())
}`,
      answer: '33',
      explanation: "Three tasks each add 1 and start a child task that adds 10. Each child is started while its parent is still running, so the group is never empty and `Wait` covers all six tasks: 3 + 30 = 33.",
    },
    {
      kind: 'mcq',
      prompt: 'Which bug from the Add/Done pattern does `wg.Go` make impossible?',
      options: [
        'A data race between two tasks writing the same variable',
        'Calling Add inside the new goroutine, after Wait may have returned',
        'Copying the WaitGroup by passing it by value',
        'Calling Wait twice',
      ],
      answer: 1,
      explanation: "`Go` performs the `Add(1)` in the caller before starting the goroutine. It does nothing about races between tasks, and a WaitGroup still must not be copied.",
    },
    {
      kind: 'mcq',
      prompt: 'A function started with `wg.Go` panics. What happens?',
      options: [
        'Go recovers the panic and Wait returns an error',
        'Done is called, then the panic is swallowed',
        'The panic is re-raised without calling Done, and the program crashes',
        'Only that goroutine stops; the program continues',
      ],
      answer: 2,
      explanation: "An unrecovered panic in any goroutine is fatal. `Go` deliberately skips `Done` so `Wait` can't return (and main can't exit cleanly) before the crash is reported.",
    },
  ],
  exercises: [
    {
      id: 'l4-waitgroup-go-ex1',
      title: 'Concurrent tree sizes with wg.Go',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `TotalSize(root)`, which returns the sum of `Size` over every node in the tree. Visit each child in its own goroutine using `wg.Go`, starting child tasks from inside parent tasks, and wait once at the top.",
        "Use an `atomic.Int64` or a mutex for the running total. The test builds a tree of a few hundred nodes.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Node struct {
	Size     int64
	Children []*Node
}

// TotalSize sums Size over every node, visiting children concurrently.
func TotalSize(root *Node) int64 {
	var wg sync.WaitGroup
	var total atomic.Int64
	// TODO: define a visit function that adds n.Size to total and
	// starts a wg.Go task for each child, then start it for root.
	_ = &wg
	return total.Load()
}

func main() {
	tree := &Node{Size: 1, Children: []*Node{{Size: 2}, {Size: 3, Children: []*Node{{Size: 4}}}}}
	fmt.Println(TotalSize(tree))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Node struct {
	Size     int64
	Children []*Node
}

// TotalSize sums Size over every node, visiting children concurrently.
func TotalSize(root *Node) int64 {
	var wg sync.WaitGroup
	var total atomic.Int64
	var visit func(n *Node)
	visit = func(n *Node) {
		total.Add(n.Size)
		for _, c := range n.Children {
			wg.Go(func() { visit(c) })
		}
	}
	if root != nil {
		wg.Go(func() { visit(root) })
	}
	wg.Wait()
	return total.Load()
}

func main() {
	tree := &Node{Size: 1, Children: []*Node{{Size: 2}, {Size: 3, Children: []*Node{{Size: 4}}}}}
	fmt.Println(TotalSize(tree))
}`,
      hints: [
        "Declare `var visit func(n *Node)` first so the function can refer to itself.",
        "Inside `visit`: `total.Add(n.Size)`, then `wg.Go(func() { visit(c) })` for each child. Starting tasks from a running task is fine because the group isn't empty.",
        "Start the root with `wg.Go(func() { visit(root) })`, then `wg.Wait()` once, then return `total.Load()`. Handle a nil root.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func build(depth, fanout int, size *int64, count *int64) *Node {
	*count++
	*size += int64(depth + 1)
	n := &Node{Size: int64(depth + 1)}
	if depth == 0 {
		return n
	}
	for range fanout {
		n.Children = append(n.Children, build(depth-1, fanout, size, count))
	}
	return n
}

func TestTotalSize(t *testing.T) {
	var want, count int64
	root := build(5, 3, &want, &count)
	if got := TotalSize(root); got != want {
		t.Fatalf("TotalSize = %d, want %d (%d nodes)", got, want, count)
	}
}

func TestTotalSizeSmall(t *testing.T) {
	tree := &Node{Size: 1, Children: []*Node{{Size: 2}, {Size: 3, Children: []*Node{{Size: 4}}}}}
	if got := TotalSize(tree); got != 10 {
		t.Fatalf("TotalSize = %d, want 10", got)
	}
	if got := TotalSize(nil); got != 0 {
		t.Fatalf("TotalSize(nil) = %d, want 0", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: the full tree (364 nodes) and the small tree sum correctly.',
    },
  ],
  summary: [
    '`wg.Go(f)` (Go 1.25) runs f in a new goroutine and counts it; Done happens automatically when f returns.',
    'Add runs in the caller before the goroutine starts, so the Add-inside-goroutine bug cannot happen.',
    'Rule: if the group is empty, Go must happen before Wait; running tasks may start more tasks.',
    'If f panics, Go re-panics without calling Done, so the crash is never masked.',
    '`go fix` (waitgroupgo fixer, renamed in Go 1.27) rewrites Add/go/Done to wg.Go in modules at go 1.25+.',
  ],
  furtherReading: [
    { title: 'Package sync: WaitGroup.Go', url: 'https://pkg.go.dev/sync#WaitGroup.Go', kind: 'package' },
    { title: 'Go 1.25 release notes', url: 'https://go.dev/doc/go1.25', kind: 'official' },
    { title: 'Command go: go fix', url: 'https://pkg.go.dev/cmd/go#hdr-Apply_fixes_suggested_by_static_checkers', kind: 'official' },
  ],
  glossary: ['waitgroup', 'goroutine', 'go-fix', 'panic'],
  thinking: {
    model: '`wg.Go(f)` folds the Add, the `go` statement and the deferred Done into one call, so the counting cannot be wrong. One timing rule remains: do not start new tasks from outside the group once Wait may have seen the count reach zero.',
    questions: [
      'Am I passing a function value, not the result of calling one?',
      'Is a leftover `wg.Done()` inside a task now counting twice?',
      'Could a task be started from outside after Wait has already seen zero?',
      'What should happen if a task panics?',
    ],
    approach: [
      'Replace `wg.Add(1); go func() { defer wg.Done(); ... }()` with `wg.Go(func() { ... })`.',
      'Delete any Done calls left inside the tasks.',
      'Start tasks before Wait, or from inside tasks that are already counted.',
      'Let `go fix` modernize old code, then review the diff.',
    ],
    rulesOfThumb: [
      '`wg.Go(work())` calls work right away and passes its return value; you want `wg.Go(work)` or a func literal.',
      'Tasks that return errors or need fail-fast cancellation belong in errgroup, not a WaitGroup.',
      'If a task can panic and you want an error instead of a crash, recover inside f; Go will not call Done for a panicking task.',
    ],
    misconceptions: [
      {
        myth: '`wg.Go` removes every WaitGroup rule.',
        reality: 'It removes the Add/Done bookkeeping; the rule about not adding work after Wait may have returned still applies.',
      },
    ],
    models: ['simplest-thing-then-evolve', 'run-it-in-your-head'],
  },
}
