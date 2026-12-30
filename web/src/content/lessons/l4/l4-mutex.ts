import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-mutex',
  moduleId: 'l4-m18-mutex',
  title: 'Protecting state with sync.Mutex',
  minutes: 14,
  objectives: [
    'Guard shared state with `sync.Mutex` using `Lock` and `defer Unlock`',
    'Design a type that is safe for concurrent use by keeping the mutex next to the data it guards',
    'Keep a check and the update it depends on inside one critical section',
    'Describe what the mutex guarantees (spec) and how gc implements waiting (normal and starvation modes)',
  ],
  skills: ['concurrency'],
  intro: md(
    "A **mutex** (mutual exclusion lock) lets exactly one goroutine at a time run a piece of code, the **critical section**. Everyone else who calls `Lock` waits until the holder calls `Unlock`. It is the most direct fix for the lost-update problem: if every access to some state happens while holding the same mutex, accesses can't interleave.",
    "Go's `sync.Mutex` is deliberately minimal: `Lock`, `Unlock`, and the rarely needed `TryLock`. Its zero value is an unlocked mutex, so you embed it in a struct and never initialize it. The skill is not in calling it; it's in deciding **what** the mutex guards, keeping every access to that data under it, and keeping the critical section small.",
  ),
  analogy: md(
    "A single-occupancy restroom with one key on a hook. You take the key (Lock), use the room, put the key back (Unlock). If the key is gone, you wait in line. The room is never shared, and the key rule only works if everyone uses it: someone who climbs in through the window (an unsynchronized access) breaks the whole arrangement.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 3 } },
    caption: md(
      "**Conceptual simulation** (not real execution). The same counter as the race scenario, now guarded by `mu`. While one goroutine holds the lock, the others are parked in `mu.Lock()`, so the load and store of `counter++` can never interleave. Reshuffle the seed as often as you like: the total is always correct. Compare the timeline with the `race` scenario from the previous lesson.",
    ),
  },
  internals: md(
    "### What is guaranteed (spec-level, from the sync package and the memory model)",
    "- At most one goroutine holds the lock at a time.\n- For any `n < m`, the n-th call to `Unlock` **synchronizes before** the m-th `Lock` returns. So everything written before an `Unlock` is visible to whoever locks next. This is a happens-before edge, and it is what makes the writes inside the critical section visible.\n- The zero value is an unlocked mutex. A Mutex **must not be copied** after first use (next lesson).\n- A locked Mutex is not tied to a goroutine: one goroutine may lock it and another unlock it. Calling `Unlock` on an unlocked mutex is a **fatal error** (`fatal error: sync: unlock of unlocked mutex`), which cannot be recovered.\n- Go mutexes are **not reentrant**: locking a mutex you already hold blocks forever.",
    "### How gc implements it (implementation detail)",
    "The mutex is a small struct (a state word and a semaphore). An uncontended `Lock` is a single compare-and-swap. Under contention a goroutine may spin briefly on a multicore machine, then parks on a runtime semaphore, giving its thread to other goroutines.",
    "It has two modes. In **normal mode**, a woken waiter competes with newly arriving goroutines, which often win because they are already running on a CPU; this maximizes throughput. If a waiter fails to get the lock for more than **1 ms**, the mutex switches to **starvation mode**: ownership is handed directly to the waiter at the front of the queue, and newcomers queue behind it. It switches back once the queue drains. This is why a Go mutex is \"mostly fair\" without paying for strict FIFO all the time.",
    "### Design: the mutex lives next to its data",
    fence(`type Inventory struct {
	mu    sync.Mutex     // guards stock
	stock map[string]int
}`),
    "Put the mutex directly above the fields it guards and say so in a comment. Make the fields unexported and access them only through methods that lock. Then \"is this access synchronized?\" has a local answer.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"sync"
)

// Inventory is safe for concurrent use. mu guards stock.
type Inventory struct {
	mu    sync.Mutex
	stock map[string]int
}

func NewInventory() *Inventory {
	return &Inventory{stock: map[string]int{}}
}

func (inv *Inventory) Add(item string, n int) {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	inv.stock[item] += n
}

var ErrOutOfStock = errors.New("out of stock")

// Take removes n items if enough are in stock. The check and the update
// happen under one lock, so no other goroutine can sneak in between.
func (inv *Inventory) Take(item string, n int) error {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	if inv.stock[item] < n {
		return ErrOutOfStock
	}
	inv.stock[item] -= n
	return nil
}

func (inv *Inventory) Count(item string) int {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	return inv.stock[item]
}

func main() {
	inv := NewInventory()
	inv.Add("apple", 50)

	var wg sync.WaitGroup
	var okMu sync.Mutex
	taken := 0
	for range 8 { // 8 buyers each try to take 10 apples
		wg.Go(func() {
			if err := inv.Take("apple", 10); err == nil {
				okMu.Lock()
				taken++
				okMu.Unlock()
			}
		})
	}
	for range 4 { // meanwhile, 4 deliveries of 1 pear
		wg.Go(func() { inv.Add("pear", 1) })
	}
	wg.Wait()

	fmt.Println("successful buyers:", taken)
	fmt.Println("apples left:", inv.Count("apple"))
	fmt.Println("pears:", inv.Count("pear"))
}`,
    expectedOutput: `successful buyers: 5
apples left: 0
pears: 4`,
  },
  walkthrough: [
    { lines: [9, 17], text: "The mutex sits right above the map it guards. The zero-value `sync.Mutex` is ready to use; only the map needs initializing. `NewInventory` returns a pointer so every caller shares one mutex." },
    { lines: [19, 23], text: "The standard shape: `Lock`, then `defer Unlock` on the next line, then the work. The deferred unlock runs on every return path, including panics." },
    { lines: [25, 37], text: "`Take` checks the stock **and** subtracts inside one critical section. If the check and the update were in two separately locked calls, two buyers could both see 10 apples and both take them." },
    { lines: [39, 43], text: "Reads take the lock too. A read concurrent with a write is still a data race." },
    { lines: [49, 64], text: "Eight buyers race to take 10 apples each from 50, while pears are delivered concurrently. A separate small mutex guards the `taken` counter: it's different data, so it gets its own lock." },
    { lines: [66, 68], text: "Exactly 5 buyers succeed and 0 apples remain on every run, because the check-and-take is atomic with respect to the other buyers. Which 5 buyers win varies; the totals do not." },
  ],
  mistakes: [
    {
      title: 'Returning early without unlocking',
      wrong: `func (inv *Inventory) Take(item string, n int) error {
	inv.mu.Lock()
	if inv.stock[item] < n {
		return ErrOutOfStock // still locked!
	}
	inv.stock[item] -= n
	inv.mu.Unlock()
	return nil
}`,
      right: `func (inv *Inventory) Take(item string, n int) error {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	if inv.stock[item] < n {
		return ErrOutOfStock
	}
	inv.stock[item] -= n
	return nil
}`,
      explanation: "The first out-of-stock call leaves the mutex locked, and every later call blocks in `Lock` forever. If nothing else can run you get `fatal error: all goroutines are asleep - deadlock!`; in a server the affected requests just hang. `defer Unlock()` right after `Lock()` makes this impossible.",
    },
    {
      title: 'Checking and acting under separate locks',
      wrong: `if inv.Count("apple") >= 10 { // lock, read, unlock
	inv.Remove("apple", 10)       // lock, write, unlock
}`,
      right: `if err := inv.Take("apple", 10); err != nil { // one lock for both
	// handle out of stock
}`,
      explanation: "Every individual access is synchronized, so there is no data race, but another goroutine can take the apples between the check and the removal, driving the stock negative. Invariants that span several steps need those steps in one critical section. (Module 23 calls this a check-then-act race condition.)",
    },
    {
      title: 'Leaking the guarded data out of the lock',
      wrong: `func (inv *Inventory) All() map[string]int {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	return inv.stock // caller now reads the map with no lock
}`,
      right: `func (inv *Inventory) All() map[string]int {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	return maps.Clone(inv.stock)
}`,
      explanation: "The lock protects the map only while it's held. Once the map escapes, callers read and range it while other goroutines write it: a data race, and possibly `fatal error: concurrent map read and map write`. Return a copy.",
    },
    {
      title: 'Unlocking a mutex that is not locked',
      wrong: `var mu sync.Mutex
mu.Unlock()`,
      right: `var mu sync.Mutex
mu.Lock()
defer mu.Unlock()`,
      explanation: md(
        "This isn't a panic you can recover from; the runtime stops the program:",
        fence(`fatal error: sync: unlock of unlocked mutex`, 'text'),
        "It usually comes from an Unlock on a path that never locked, or an Unlock both explicitly and in a defer.",
      ),
    },
  ],
  bestPractices: [
    "Write `mu.Lock()` followed immediately by `defer mu.Unlock()` unless you have a measured reason not to.",
    "Declare the mutex just above the fields it guards, with a comment, and keep those fields unexported.",
    "Lock for reads as well as writes, and never return references to guarded maps or slices.",
    "Keep each invariant (check plus update) inside a single critical section.",
    "Keep critical sections short: compute outside, lock only to read or publish shared state.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Ten goroutines each add 100 to the balance through a mutex. What is printed?',
      code: `package main

import (
	"fmt"
	"sync"
)

type Account struct {
	mu      sync.Mutex
	balance int
}

func (a *Account) Deposit(n int) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.balance += n
}

func main() {
	var acct Account
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			for range 100 {
				acct.Deposit(1)
			}
		})
	}
	wg.Wait()
	fmt.Println(acct.balance)
}`,
      answer: '1000',
      explanation: "Every update happens under the lock, so none is lost. Reading `acct.balance` directly at the end is safe because `wg.Wait()` happens after every `Done`, which happens after every deposit.",
    },
    {
      kind: 'mcq',
      prompt: 'A goroutine already holding `mu` calls `mu.Lock()` again. What happens?',
      options: [
        'It succeeds; Go mutexes are reentrant',
        'It panics with "mutex already locked"',
        'It blocks forever, because Go mutexes are not reentrant',
        'It returns immediately without locking',
      ],
      answer: 2,
      explanation: "A Go mutex does not know who holds it, so the second `Lock` waits for an `Unlock` that will never come. Structure code so locked helpers assume the lock is already held (e.g. name them `fooLocked`).",
    },
    {
      kind: 'findbug',
      prompt: 'Calls to `Get` occasionally hang forever. Click the buggy line.',
      code: `func (c *Cache) Get(key string) (string, bool) {
	c.mu.Lock()
	v, ok := c.items[key]
	if !ok {
		return "", false
	}
	c.mu.Unlock()
	return v, true
}`,
      bugLines: [5],
      explanation: "The miss path returns while still holding the lock; every later call blocks in `Lock`. Use `defer c.mu.Unlock()` right after locking.",
    },
    {
      kind: 'mcq',
      prompt: 'In the gc implementation, what happens when a waiter has been unable to acquire a mutex for more than about 1 ms?',
      options: [
        'The program reports a deadlock',
        'The mutex switches to starvation mode and hands ownership directly to the waiter at the front of the queue',
        'The waiter gives up and Lock returns false',
        'GOMAXPROCS is increased',
      ],
      answer: 1,
      explanation: "This is documented in the runtime source (an implementation detail, not a spec guarantee). Normal mode favors throughput; starvation mode bounds tail latency for waiters.",
    },
  ],
  exercises: [
    {
      id: 'l4-mutex-ex1',
      title: 'A concurrency-safe name registry',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish `Registry`, which maps names to IDs and is used from many goroutines at once:",
        "- `Register(name string, id int) bool` stores the name and returns true, unless the name is already registered, in which case it changes nothing and returns false.\n- `Lookup(name string) (int, bool)` returns the ID.\n- `Len() int` returns how many names are registered.",
        "The test registers the same 50 names from 20 goroutines at once and requires **exactly one** success per name.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Registry is safe for concurrent use.
type Registry struct {
	mu  sync.Mutex // guards ids
	ids map[string]int
}

func NewRegistry() *Registry {
	return &Registry{ids: map[string]int{}}
}

// Register stores name → id unless name is already taken. It reports whether it stored it.
func (r *Registry) Register(name string, id int) bool {
	// TODO
	return false
}

// Lookup returns the id for name.
func (r *Registry) Lookup(name string) (int, bool) {
	// TODO
	return 0, false
}

// Len returns the number of registered names.
func (r *Registry) Len() int {
	// TODO
	return 0
}

func main() {
	r := NewRegistry()
	fmt.Println(r.Register("ada", 1), r.Register("ada", 2))
	fmt.Println(r.Lookup("ada"))
	fmt.Println(r.Len())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Registry is safe for concurrent use.
type Registry struct {
	mu  sync.Mutex // guards ids
	ids map[string]int
}

func NewRegistry() *Registry {
	return &Registry{ids: map[string]int{}}
}

// Register stores name → id unless name is already taken. It reports whether it stored it.
func (r *Registry) Register(name string, id int) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, taken := r.ids[name]; taken {
		return false
	}
	r.ids[name] = id
	return true
}

// Lookup returns the id for name.
func (r *Registry) Lookup(name string) (int, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	id, ok := r.ids[name]
	return id, ok
}

// Len returns the number of registered names.
func (r *Registry) Len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.ids)
}

func main() {
	r := NewRegistry()
	fmt.Println(r.Register("ada", 1), r.Register("ada", 2))
	fmt.Println(r.Lookup("ada"))
	fmt.Println(r.Len())
}`,
      hints: [
        "Every method starts with `r.mu.Lock()` and `defer r.mu.Unlock()`.",
        "In `Register`, the \"is it taken?\" check and the store must be in the same critical section.",
        "Use the comma-ok form: `if _, taken := r.ids[name]; taken { return false }`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
)

func TestRegisterOnce(t *testing.T) {
	r := NewRegistry()
	var wins atomic.Int64
	var wg sync.WaitGroup
	for g := range 20 {
		wg.Go(func() {
			for i := range 50 {
				if r.Register(fmt.Sprint("name-", i), g) {
					wins.Add(1)
				}
			}
		})
	}
	wg.Wait()
	if n := wins.Load(); n != 50 {
		t.Fatalf("%d successful registrations, want exactly 50 (one per name)", n)
	}
	if n := r.Len(); n != 50 {
		t.Fatalf("Len() = %d, want 50", n)
	}
	if _, ok := r.Lookup("name-7"); !ok {
		t.Fatal("Lookup(name-7) not found")
	}
}

func TestRegisterKeepsFirst(t *testing.T) {
	r := NewRegistry()
	if !r.Register("ada", 1) {
		t.Fatal("first Register returned false")
	}
	if r.Register("ada", 2) {
		t.Fatal("second Register of the same name returned true")
	}
	if id, ok := r.Lookup("ada"); !ok || id != 1 {
		t.Fatalf("Lookup(ada) = %d, %v; want 1, true", id, ok)
	}
	if _, ok := r.Lookup("bob"); ok {
		t.Fatal("Lookup(bob) found a name that was never registered")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: exactly one winner per name, and the first registration is kept.',
    },
  ],
  summary: [
    '`sync.Mutex` lets one goroutine at a time into a critical section; its zero value is ready to use.',
    'Unlock synchronizes before the next Lock, which is what makes writes in the critical section visible.',
    'Write `Lock` then `defer Unlock`; keep the mutex beside the fields it guards and access them only through locking methods.',
    'Put a check and the update that depends on it in one critical section; synchronize reads too; never leak guarded maps.',
    'Go mutexes are not reentrant; unlocking an unlocked mutex is a fatal error; gc switches to starvation mode after 1 ms waits.',
  ],
  furtherReading: [
    { title: 'Package sync: Mutex', url: 'https://pkg.go.dev/sync#Mutex', kind: 'package' },
    { title: 'The Go Memory Model: Locks', url: 'https://go.dev/ref/mem#locks', kind: 'spec' },
    { title: 'A Tour of Go: sync.Mutex', url: 'https://go.dev/tour/concurrency/9', kind: 'tutorial' },
    { title: 'Go by Example: Mutexes', url: 'https://gobyexample.com/mutexes', kind: 'tutorial' },
  ],
  glossary: ['mutex', 'data-race', 'happens-before', 'deadlock', 'critical-section', 'race-condition', 'useful-zero-value'],
  thinking: {
    model: 'A mutex draws a fence around some data and the code that touches it: one goroutine inside at a time. The fence protects an invariant, not a variable, so every read, check and update of related state must happen inside the same fence.',
    questions: [
      'What data does this mutex guard, and does a comment next to it say so?',
      'What invariant ties those fields together?',
      'Is every check and the update that depends on it inside one Lock/Unlock?',
      'Does any pointer, slice or map into the guarded data escape the critical section?',
      'Is Unlock guaranteed on every path?',
    ],
    approach: [
      'Put the mutex in the struct directly above the fields it guards, and say which ones.',
      'Keep those fields unexported so only methods reach them.',
      'Start each method with `mu.Lock()` and `defer mu.Unlock()`.',
      'Return copies of guarded maps and slices, never the originals.',
      'Shrink critical sections only after a profile shows contention.',
    ],
    rulesOfThumb: [
      'Lock, then `defer Unlock` on the next line; deviate only with a reason.',
      'The zero `sync.Mutex` is ready to use; no constructor needed.',
      'If one decision takes the lock twice, the decision is not atomic.',
    ],
    misconceptions: [
      {
        myth: 'A mutex protects a variable.',
        reality: 'It protects only code that agrees to take it: a read that skips the lock is still a race, and two separately locked steps can still interleave.',
      },
    ],
    models: ['invariants-first', 'where-is-the-state', 'zero-value-useful'],
  },
}
