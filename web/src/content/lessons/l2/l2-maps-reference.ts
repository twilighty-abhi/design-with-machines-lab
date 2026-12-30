import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"fmt"
	"maps"
)

func addBonus(m map[string]int) {
	m["bob"] += 10
}

func main() {
	scores := map[string]int{"bob": 5}
	alias := scores
	addBonus(scores)
	backup := maps.Clone(scores)
	alias["bob"] = 0
	fmt.Println(scores["bob"], backup["bob"])
}`

const T1 = 'tbl1'
const T2 = 'tbl2'
const mv = (name: string, value: string, to: string, changed = false) => ({ name, type: 'map[string]int', value, pointsTo: to, changed: changed || undefined })
const tbl = (id: string, label: string, bob: string, changed = false) => ({ id, label, fields: [{ name: '"bob"', type: 'int', value: bob, changed: changed || undefined }] })

export const lesson: Lesson = {
  id: 'l2-maps-reference',
  moduleId: 'l2-m06-maps',
  title: 'Maps are references (and not goroutine-safe)',
  minutes: 10,
  glossary: ['map', 'data-race', 'mutex', 'rwmutex', 'concurrency'],
  objectives: [
    'Explain why a callee\'s writes to a map parameter are visible to the caller',
    'Copy a map deliberately with `maps.Clone`',
    'Update struct values stored in a map (copy-modify-store, or store pointers)',
    'Explain why concurrent map writes are a fatal error and protect maps with a mutex',
  ],
  skills: ['data-structures', 'concurrency'],
  intro: md(
    "A map variable does not contain the entries. It holds a **reference** (in the gc implementation, a pointer) to a hash table managed by the runtime. Assigning a map or passing it to a function copies that reference, so every copy sees and modifies the **same** entries.",
    "That makes maps cheap to pass around and lets helper functions fill or update them. It also means there is no automatic defensive copy: if you want an independent map, you must create one with `maps.Clone`.",
    "Shared access has a sharp edge in concurrent code. Maps are **not safe for concurrent use**: if one goroutine writes while another reads or writes, the program is broken, and the runtime often detects it and kills the process with a `fatal error` that `recover` cannot catch.",
  ),
  analogy: md(
    "A map variable is a key card to a storage room, not the room itself. Copying the card gives someone else access to the same room; anything they move, you see. `maps.Clone` is building a second room with copies of everything. And two people rearranging the same room at once without coordinating is how things get broken; a mutex is the sign-up sheet on the door.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Map variables share one table',
        code: traceCode,
        steps: [
          { line: 13, note: 'The literal creates a hash table; `scores` holds a reference to it.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:5]', T1, true)] }], heap: [tbl(T1, 'hash table 1', '5')] },
          { line: 14, note: '`alias := scores` copies the reference, not the table. Two names, one table.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:5]', T1), mv('alias', 'map[bob:5]', T1, true)] }], heap: [tbl(T1, 'hash table 1', '5')] },
          { line: 8, note: 'Passing the map to `addBonus` copies the reference again.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:5]', T1), mv('alias', 'map[bob:5]', T1)] }, { func: 'addBonus', vars: [mv('m', 'map[bob:5]', T1, true)] }], heap: [tbl(T1, 'hash table 1', '5')] },
          { line: 9, note: 'The callee updates the shared table. No pointer or return value needed.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:15]', T1, true), mv('alias', 'map[bob:15]', T1, true)] }, { func: 'addBonus', vars: [mv('m', 'map[bob:15]', T1)] }], heap: [tbl(T1, 'hash table 1', '15', true)] },
          { line: 16, note: '`maps.Clone` builds a **second** table with copies of the entries.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:15]', T1), mv('alias', 'map[bob:15]', T1), mv('backup', 'map[bob:15]', T2, true)] }], heap: [tbl(T1, 'hash table 1', '15'), tbl(T2, 'hash table 2 (clone)', '15')] },
          { line: 17, note: 'Writing through `alias` changes table 1, which `scores` also sees. The clone is untouched.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:0]', T1, true), mv('alias', 'map[bob:0]', T1, true), mv('backup', 'map[bob:15]', T2)] }], heap: [tbl(T1, 'hash table 1', '0', true), tbl(T2, 'hash table 2 (clone)', '15')] },
          { line: 18, note: 'Prints `0 15`.', frames: [{ func: 'main', vars: [mv('scores', 'map[bob:0]', T1), mv('alias', 'map[bob:0]', T1), mv('backup', 'map[bob:15]', T2)] }], heap: [tbl(T1, 'hash table 1', '0'), tbl(T2, 'hash table 2 (clone)', '15')], output: '0 15\n' },
        ],
      },
    },
    caption: md(
      "Every map variable is an arrow to a table. Assignment and calls copy arrows; only `maps.Clone` (or building a new map) copies the table. The tables are a simplified model of the runtime's hash table structure.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 4 } },
      caption: md(
        "A shared map needs the same protection as this shared counter: every goroutine takes the mutex before touching it. Without the lock, map writes are not just \"lost updates\" as in the race scenario: they can corrupt the table, so the runtime stops the program. This is a **conceptual simulation**.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "- The zero value of a map is `nil`, and writing to a nil map panics. Copying a map value does not copy the entries: every copy refers to the same underlying data structure (Effective Go: \"Like slices, maps hold references to an underlying data structure\").\n- Map elements are **not addressable**: `&m[k]` and `m[k].Field = v` are compile errors.\n- The spec says nothing about concurrency; the Go memory model says a program with a data race may behave unpredictably, and the Go FAQ states that map operations are not atomic, so concurrent access needs external synchronization.",
    "### gc implementation detail",
    "- A `map[K]V` value is a single pointer to the runtime's map header, so passing it costs one word.\n- The runtime sets a \"writing\" flag during map writes. If another access sees the flag, it calls `fatal(\"concurrent map writes\")` (or `concurrent map read and map write`). A fatal error is **not a panic**: deferred functions don't run and `recover` cannot stop it. Detection is best-effort; a race can also go undetected and silently corrupt data, which is why `go test -race` exists.",
  ),
  deepDive: md(
    "### Recorded fatal error",
    "Eight goroutines writing the same map without a lock. Recorded with Go 1.27.5 (trimmed; goroutine numbers vary from run to run):",
    fence(`fatal error: concurrent map writes

goroutine 9 [running]:
internal/runtime/maps.fatal({0x49dfcd?, 0x0?})
	.../runtime/panic.go:1197 +0x18
main.main.func1()
	.../main.go:14 +0x38`, 'text'),
    "### Choosing a protection",
    "- `sync.Mutex` (or `sync.RWMutex` for read-heavy maps) guarding a plain map is the default. Keep the mutex and the map together in one struct.\n- `sync.Map` is specialized for two cases the docs name: keys written once and read many times, or goroutines working on disjoint key sets. It is untyped (`any`) and usually slower otherwise.\n- Or avoid sharing: let one goroutine own the map and send it updates over a channel.",
    "### Struct values: copy or pointer?",
    "`map[K]T` stores copies, so updates are read-modify-write. `map[K]*T` lets you update in place, but then values are shared with anyone holding the pointer. Pick based on whether entries are values or entities (the value vs pointer semantics lesson covers this).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"sync"
)

type Account struct {
	Owner   string
	Balance int
}

func fill(m map[string]int) {
	m["a"] = 1
	m["b"] = 2
}

type SafeCounter struct {
	mu sync.Mutex
	m  map[string]int
}

func (c *SafeCounter) Inc(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[key]++
}

func main() {
	m := make(map[string]int)
	fill(m)
	fmt.Println(m, len(m))

	byVal := map[string]Account{"x": {"ann", 100}}
	acc := byVal["x"]
	acc.Balance += 50
	byVal["x"] = acc
	fmt.Println(byVal["x"].Balance)

	byPtr := map[string]*Account{"y": {"bob", 10}}
	byPtr["y"].Balance += 5
	fmt.Println(byPtr["y"].Balance)

	c := SafeCounter{m: make(map[string]int)}
	var wg sync.WaitGroup
	for range 100 {
		wg.Go(func() { c.Inc("hits") })
	}
	wg.Wait()
	fmt.Println(c.m["hits"])

	snapshot := maps.Clone(m)
	m["a"] = 100
	fmt.Println(snapshot["a"], m["a"])
}`,
    expectedOutput: `map[a:1 b:2] 2
150
15
100
1 100`,
  },
  walkthrough: [
    { lines: [31, 33], text: "`fill` receives a copy of the map reference and writes entries the caller sees. The map must already exist (`make`); `fill` could not create it for the caller." },
    { lines: [35, 39], text: "Struct values in a map are copies. Read the value, modify the copy, store it back: copy-modify-store." },
    { lines: [41, 43], text: "With pointer values, `byPtr[\"y\"].Balance += 5` modifies the struct the pointer refers to; the map itself is only read. (In the literal, `&Account` is elided.)" },
    { lines: [19, 28], text: "`SafeCounter` keeps the mutex next to the map it protects. Every access goes through a method that locks first." },
    { lines: [45, 51], text: "100 goroutines increment concurrently (`WaitGroup.Go`, Go 1.25). The mutex serializes the map writes, so the result is exactly 100 and the runtime never sees a concurrent write." },
    { lines: [53, 55], text: "`maps.Clone` makes an independent copy; later writes to `m` don't affect `snapshot`." },
  ],
  mistakes: [
    {
      title: 'Expecting a function to create the caller\'s map',
      wrong: `var m map[string]int
fill(m) // fill does m["a"] = 1`,
      right: `m := make(map[string]int)
fill(m)
// or: func build() map[string]int { m := map[string]int{}; ...; return m }`,
      explanation: md(
        "The callee gets a copy of a nil reference; there is no table to write into:",
        fence(`panic: assignment to entry in nil map`, 'text'),
        "A function can only fill a map that already exists. If it must create one, return it.",
      ),
    },
    {
      title: 'Assigning to a field of a struct stored in a map',
      wrong: `accounts := map[string]Account{}
accounts["k"].Balance = 3`,
      right: `a := accounts["k"]
a.Balance = 3
accounts["k"] = a
// or store pointers: map[string]*Account`,
      explanation: md(
        "Map elements are not addressable (they can move when the table grows):",
        fence(`./main.go:11:2: cannot assign to struct field accounts["k"].Balance in map`, 'text'),
      ),
    },
    {
      title: 'Writing a map from several goroutines',
      wrong: `for i := range 8 {
	go func() { m[i] = i }() // unsynchronized writes
}`,
      right: `var mu sync.Mutex
for i := range 8 {
	go func() {
		mu.Lock()
		m[i] = i
		mu.Unlock()
	}()
}`,
      explanation: "Often ends in `fatal error: concurrent map writes`, which kills the whole process and cannot be recovered. Even concurrent reads mixed with one writer are unsafe. Guard every access (reads too) with the same mutex.",
    },
    {
      title: 'Thinking assignment copies a map',
      wrong: `defaults := map[string]int{"retries": 3}
cfg := defaults
cfg["retries"] = 10 // also changes defaults!`,
      right: `cfg := maps.Clone(defaults)
cfg["retries"] = 10`,
      explanation: "`cfg := defaults` copies the reference. Use `maps.Clone` whenever you need to modify a map without affecting the original.",
    },
  ],
  bestPractices: [
    "Pass maps directly (never `*map[K]V`); callee writes are visible to the caller.",
    "Clone (`maps.Clone`) before modifying a map someone else owns, and when returning internal maps from an API.",
    "Bundle a map with the `sync.Mutex` that protects it in one struct, and access it only through methods.",
    "Use `map[K]*T` when entries are entities updated in place; `map[K]T` with copy-modify-store for small values.",
    "Run tests with `-race` in CI to catch unsynchronized map access the runtime might miss.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"maps"
)

func reset(m map[string]int) {
	for k := range m {
		m[k] = 0
	}
	m = map[string]int{"new": 1}
}

func main() {
	a := map[string]int{"x": 1, "y": 2}
	b := a
	c := maps.Clone(a)
	reset(b)
	fmt.Println(a, b, c)
}`,
      answer: 'map[x:0 y:0] map[x:0 y:0] map[x:1 y:2]',
      explanation: "`reset` zeroes the entries of the shared table, so `a` and `b` (same table) both show zeros. Reassigning the parameter `m` only changes the callee's local variable. `c` is an independent clone.",
    },
    {
      kind: 'mcq',
      prompt: 'Two goroutines write to the same map without synchronization. What can happen?',
      options: [
        'Nothing; map operations are atomic in Go',
        'A recoverable panic that a deferred recover can catch',
        'The runtime may detect it and abort with a fatal error that cannot be recovered, or the map may be silently corrupted',
        'A compile error',
      ],
      answer: 2,
      explanation: "Map writes are not atomic. Detection is best-effort; when it fires it is a `fatal error`, not a panic, so `recover` does not help. Use a mutex.",
    },
    {
      kind: 'findbug',
      prompt: 'This prints `100` but should print `150`. Click the line with the bug.',
      code: `type Account struct{ Balance int }

func main() {
	accts := map[string]Account{"ann": {100}}
	a := accts["ann"]
	a.Balance += 50
	fmt.Println(accts["ann"].Balance)
}`,
      bugLines: [6],
      explanation: "`a` is a copy of the map value. After modifying it, store it back with `accts[\"ann\"] = a` (missing after line 6), or use `map[string]*Account`.",
    },
  ],
  exercises: [
    {
      id: 'l2-maps-reference-ex1',
      title: 'A thread-safe inventory',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Complete `Inventory`, a map of item counts that is safe for concurrent use:",
        "- `NewInventory()` returns a ready-to-use `*Inventory`\n- `Add(item string, n int)` adds `n` to the item's count\n- `Count(item string) int` returns the current count (0 if unknown)\n- `Snapshot() map[string]int` returns a **copy**: modifying it must not affect the inventory",
        "The test adds from 50 goroutines at once and checks the totals, and checks that the snapshot is independent.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Inventory struct {
	mu    sync.Mutex
	items map[string]int
}

func NewInventory() *Inventory {
	// TODO: initialize the map
	return &Inventory{}
}

func (inv *Inventory) Add(item string, n int) {
	// TODO: lock, update, unlock
}

func (inv *Inventory) Count(item string) int {
	// TODO
	return 0
}

func (inv *Inventory) Snapshot() map[string]int {
	// TODO: return a copy
	return nil
}

func main() {
	inv := NewInventory()
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() { inv.Add("apple", 1) })
	}
	wg.Wait()
	fmt.Println(inv.Count("apple"))
}`,
      solution: `package main

import (
	"fmt"
	"maps"
	"sync"
)

type Inventory struct {
	mu    sync.Mutex
	items map[string]int
}

func NewInventory() *Inventory {
	return &Inventory{items: make(map[string]int)}
}

func (inv *Inventory) Add(item string, n int) {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	inv.items[item] += n
}

func (inv *Inventory) Count(item string) int {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	return inv.items[item]
}

func (inv *Inventory) Snapshot() map[string]int {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	return maps.Clone(inv.items)
}

func main() {
	inv := NewInventory()
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() { inv.Add("apple", 1) })
	}
	wg.Wait()
	fmt.Println(inv.Count("apple"))
}`,
      hints: [
        "`NewInventory` must `make` the map, or `Add` panics on a nil map.",
        "Every method, including `Count`, starts with `inv.mu.Lock()` and `defer inv.mu.Unlock()`.",
        "`Snapshot` returns `maps.Clone(inv.items)` while holding the lock.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestInventory(t *testing.T) {
	inv := NewInventory()
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Go(func() {
			inv.Add("apple", 1)
			if i%2 == 0 {
				inv.Add("pear", 2)
			}
			_ = inv.Count("apple")
		})
	}
	wg.Wait()
	if got := inv.Count("apple"); got != 50 {
		t.Fatalf("apple = %d, want 50", got)
	}
	if got := inv.Count("pear"); got != 50 {
		t.Fatalf("pear = %d, want 50", got)
	}
	if got := inv.Count("kiwi"); got != 0 {
		t.Fatalf("kiwi = %d, want 0", got)
	}
	snap := inv.Snapshot()
	if snap["apple"] != 50 {
		t.Fatalf("snapshot apple = %d, want 50", snap["apple"])
	}
	snap["apple"] = -1
	if inv.Count("apple") != 50 {
		t.Fatal("modifying the snapshot changed the inventory")
	}
}`,
      },
      expectedOutputDescription: '`TestInventory` passes.',
    },
  ],
  summary: [
    'A map value is a reference to a runtime table; assignment and calls share the entries.',
    'Use `maps.Clone` for an independent copy; a callee cannot create the caller\'s map, only fill it.',
    'Map elements are not addressable: copy-modify-store struct values, or store pointers.',
    'Maps are not goroutine-safe; unsynchronized writes can trigger an unrecoverable `fatal error`.',
    'Guard maps with a mutex in the same struct (or use `sync.Map` for its specific cases).',
  ],
  furtherReading: [
    { title: 'Go maps in action (Concurrency section)', url: 'https://go.dev/blog/maps', kind: 'blog' },
    { title: 'Go FAQ: Why are map operations not defined to be atomic?', url: 'https://go.dev/doc/faq#atomic_maps', kind: 'official' },
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'sync.Map', url: 'https://pkg.go.dev/sync#Map', kind: 'package' },
  ],
  thinking: {
    model:
      "A map variable is a handle to one shared table, so the useful question is never \"was the map copied?\" but \"who else holds a handle to this table, and might any of them write while I read?\"",
    questions: [
      'Who else holds this map: the caller, a struct field, a cache, another goroutine?',
      'Do I want callers to see my changes, or do I need `maps.Clone`?',
      'Am I trying to modify a struct stored as a map value in place?',
      'Can two goroutines touch this map at the same time, even if one only reads?',
      'Which mutex guards this map, and is it right next to it in the struct?',
    ],
    approach: [
      'Trace every place the map value flows: assignments, parameters, fields, return values.',
      'At each API boundary decide: share on purpose, or clone (on the way in, on the way out, or both).',
      'For struct values, either copy-modify-store (`v := m[k]; v.N++; m[k] = v`) or store pointers.',
      'List the goroutines that can reach the map; if any writes, put a `sync.Mutex` (or `RWMutex`) beside it and lock every access.',
      'Run the tests with `-race` to confirm.',
    ],
    rulesOfThumb: [
      'Returning an internal map from a method hands callers a way to mutate your state; return a clone or an iterator.',
      'Keep the mutex and the map in the same struct and never export the map field.',
      "Reach for `sync.Map` only for its documented cases (keys written once and read many times, or goroutines working on disjoint keys); otherwise a mutex is simpler and often faster.",
      'A concurrent map write is a `fatal error`, not a panic: `recover` cannot save the process.',
    ],
    misconceptions: [
      {
        myth: 'Concurrent reads plus one writer is fine for a map.',
        reality: 'Any write concurrent with any other access is a data race. Readers need the lock too, or a read lock with `RWMutex`.',
      },
      {
        myth: 'A function can give the caller a new map by assigning to its map parameter.',
        reality: 'Assigning to the parameter changes only the local copy of the handle. Return the new map instead.',
      },
    ],
    models: ['where-is-the-state', 'one-owner-per-resource', 'boundaries-and-contracts'],
  },
}
