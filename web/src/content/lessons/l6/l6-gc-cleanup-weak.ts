import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-gc-cleanup-weak',
  moduleId: 'l6-m05-gc-internals',
  title: 'Cleanups, finalizers and weak pointers',
  minutes: 14,
  objectives: [
    'Attach a cleanup with runtime.AddCleanup (Go 1.24) and avoid keeping the object reachable from it',
    'Explain why AddCleanup is preferred over runtime.SetFinalizer',
    'Use weak.Pointer (Go 1.24) for caches and canonicalization maps',
    'Know what is not guaranteed: timing, running at all, tiny objects',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "Sometimes you want to hear about an object's death. A wrapper around an OS handle should release the handle if the user forgets `Close`; a cache should drop entries nobody else uses any more. Go 1.24 added two tools for this: **`runtime.AddCleanup`**, which runs a function some time after an object becomes unreachable, and the **`weak` package**, whose `weak.Pointer[T]` refers to an object without keeping it alive.",
    "Both hook into the garbage collector, so they inherit its nature: they run *eventually*, not *promptly*, and not necessarily at all before the program exits. They are safety nets and memory-management helpers, never a replacement for explicit `Close` and `defer`. The older `runtime.SetFinalizer` still exists, but its sharp edges are why AddCleanup was added.",
  ),
  analogy: md(
    "A cleanup is a note on the fridge: *\"when this apartment is empty for good, return key #7 to the landlord\"*. The note mentions the key, not the tenant, so writing it doesn't keep the tenant around. A weak pointer is a phone number for someone who might have moved out: dialing it either reaches them or tells you the number is no longer connected, and having the number in your contacts doesn't stop anyone from moving.",
  ),
  visual: {
    spec: { kind: 'gc', props: { preset: 'basic' } },
    caption: md(
      "The **conceptual** marking model again. Weak pointers are edges the marker **does not follow**: an object reachable only through weak pointers stays white, gets swept, and every weak pointer to it starts returning nil. Cleanups are queued for objects found white at the end of marking.",
    ),
  },
  internals: md(
    "### runtime.AddCleanup (Go 1.24)",
    fence(`func AddCleanup[T, S any](ptr *T, cleanup func(S), arg S) Cleanup
func (c Cleanup) Stop()`),
    "Some time after `ptr` becomes unreachable, the runtime calls `cleanup(arg)` on a separate goroutine. Documented rules (package `runtime`):",
    "- If `ptr` is reachable from `cleanup` or `arg`, it is never collected and the cleanup never runs. `AddCleanup` panics if `arg == ptr` to catch the simplest case. So pass what the cleanup needs (a file descriptor, an ID), not the object, and don't capture the object in a closure.\n- Several cleanups may be attached to one object. There is no ordering between cleanups, even for objects in a cycle, and cycles are collected normally.\n- Cleanups may run concurrently with each other and with your goroutines; long-running ones should start their own goroutine.\n- Not guaranteed to run before program exit, for zero-size types, for objects allocated by package-level initializers, or for tiny pointer-free objects that the allocator batched into one slot with a still-live object.\n- `Cleanup.Stop` cancels it, for example in an explicit `Close`.",
    "### runtime.SetFinalizer (the old way)",
    "A finalizer receives the **object itself**, which resurrects it: the object can't be freed until the cycle *after* the finalizer runs. Only one finalizer per object; objects in a cycle that have finalizers are never collected; all finalizers run sequentially on a single goroutine, so one slow finalizer delays all others. AddCleanup avoids each of these. Prefer it in new code.",
    "### weak.Pointer[T] (Go 1.24)",
    "- `weak.Make(p)` creates a weak pointer; `w.Value()` returns the original `*T` or nil once the object has become unreachable.\n- The marker doesn't follow weak pointers, so they never keep anything alive.\n- Two weak pointers compare equal exactly when the pointers they were made from were equal, and keep that property after the object dies. That makes `weak.Pointer` usable as a map key, which is how the `unique` package (Go 1.23) canonicalizes values.\n- `Value()` is not guaranteed to *eventually* return nil (the same tiny-object batching caveat as cleanups), and it may return nil as soon as the object is unreachable. Use `runtime.KeepAlive` to keep an object alive up to a specific point.",
    "### Implementation note",
    "In the gc runtime both features use per-object *specials* attached to the object's span. Weak pointers go through an indirection handle that the GC clears when the object is swept; cleanups are queued when an object with a cleanup special is found unmarked.",
  ),
  deepDive: md(
    "### A weak-valued cache",
    fence(`type Cache[K comparable, V any] struct {
	mu sync.Mutex
	m  map[K]weak.Pointer[V]
}

func (c *Cache[K, V]) Get(k K) *V {
	c.mu.Lock()
	defer c.mu.Unlock()
	if p := c.m[k].Value(); p != nil {
		return p
	}
	return nil
}`),
    "Entries survive while someone else holds the value strongly, and quietly disappear after that. The map's *keys* and weak pointers still occupy memory, so production versions also attach a cleanup that deletes the map entry when the value dies (being careful that the cleanup doesn't reference the value).",
    "### Testing object death",
    "The GC guide recommends, for tests only: drop references, call `runtime.GC()`, then check a weak pointer or wait for a cleanup (with a timeout). Avoid tiny pointer-free objects in such tests because of allocator batching.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"time"
	"weak"
)

// Conn wraps a resource identified by an int handle.
type Conn struct {
	handle int
	buf    [256]byte
}

func open(h int, closed chan<- int) *Conn {
	c := &Conn{handle: h}
	// The cleanup gets the handle, not c: c must not stay reachable.
	runtime.AddCleanup(c, func(h int) { closed <- h }, h)
	return c
}

func main() {
	closed := make(chan int, 1)

	c := open(7, closed)
	w := weak.Make(c)
	fmt.Println("weak sees conn:", w.Value() != nil)
	fmt.Println("same object:", w == weak.Make(c))

	runtime.KeepAlive(c) // c is reachable up to here
	runtime.GC()         // now nothing strong points at the Conn

	fmt.Println("weak after GC is nil:", w.Value() == nil)
	select {
	case h := <-closed:
		fmt.Println("cleanup released handle", h)
	case <-time.After(5 * time.Second):
		fmt.Println("cleanup has not run yet")
	}
}`,
    expectedOutput: `weak sees conn: true
same object: true
weak after GC is nil: true
cleanup released handle 7`,
  },
  walkthrough: [
    { lines: [16, 21], text: "The cleanup closure captures only `closed` and receives the handle `h` as its argument. Neither references `c`, so `c` can become unreachable. Writing `func(int) { c.close() }` would keep `c` alive forever." },
    { lines: [26, 29], text: "A weak pointer doesn't keep the `Conn` alive, but while `c` is live, `Value()` returns it. Weak pointers made from the same pointer compare equal." },
    { lines: [31, 34], text: "After `KeepAlive`, `main` never uses `c` again. A full GC finds the `Conn` unreachable: the weak pointer now returns nil and the cleanup is queued." },
    { lines: [35, 40], text: "The cleanup runs on another goroutine, so `main` waits for it. The timeout is there because the runtime does not *guarantee* cleanups run; with this non-tiny object and an explicit GC, the gc runtime runs it promptly, which is what the expected output shows." },
  ],
  mistakes: [
    {
      title: 'Capturing the object in its own cleanup',
      wrong: `f := &File{fd: fd}
runtime.AddCleanup(f, func(_ int) {
	f.Close() // f is reachable from the cleanup
}, 0)`,
      right: `f := &File{fd: fd}
runtime.AddCleanup(f, func(fd int) {
	syscall.Close(fd)
}, f.fd)`,
      explanation: "The cleanup closure holds `f`, the runtime holds the cleanup, so `f` is always reachable: it is never collected and the cleanup never runs. Pass the underlying resource as `arg` instead.",
    },
    {
      title: 'Relying on a cleanup instead of Close',
      wrong: `func process(path string) {
	f, _ := os.Open(path)
	use(f) // "the cleanup will close it"
}`,
      right: `func process(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	return use(f)
}`,
      explanation: "Cleanups run only after a GC finds the object unreachable, which may be seconds or minutes later, or never before exit. Under load you run out of file descriptors first. Cleanups are a safety net for forgotten `Close` calls, not the mechanism.",
    },
    {
      title: 'Expecting weak pointers to tiny values to die',
      wrong: `x := new(int64)
w := weak.Make(x)
x = nil
runtime.GC()
fmt.Println(w.Value() == nil) // may print false forever`,
      right: `// Use weak pointers for real objects (structs with pointers,
// larger values), and never depend on exactly when they clear.`,
      explanation: "Tiny pointer-free objects may share an allocation slot with other live tiny objects, so they're not freed individually. The docs say Value is not guaranteed to eventually return nil.",
    },
  ],
  bestPractices: [
    "Release resources explicitly with `Close`/`defer`; use `AddCleanup` only as a fallback for leaks.",
    "Never let the object be reachable from its cleanup function or argument.",
    "Prefer `runtime.AddCleanup` over `runtime.SetFinalizer` in new code.",
    "Use `weak.Pointer` for caches and canonicalization; for interning comparable values, use the `unique` package directly.",
    "Keep cleanup functions short; spawn a goroutine for slow work.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: '`runtime.AddCleanup(obj, func(o *Obj) { o.release() }, obj)` — what happens?',
      options: [
        'The cleanup runs after obj becomes unreachable',
        'AddCleanup panics, because arg equals ptr (obj would always be reachable)',
        'It compiles but the cleanup runs immediately',
        'The cleanup runs exactly once at program exit',
      ],
      answer: 1,
      explanation: "If the object is reachable from the cleanup or its argument it can never be collected. AddCleanup detects the simplest form, `arg == ptr`, and panics.",
    },
    {
      kind: 'mcq',
      prompt: 'Which is an advantage of `AddCleanup` over `SetFinalizer`?',
      options: [
        'Cleanups are guaranteed to run before program exit',
        'Cleanups run synchronously inside runtime.GC()',
        'The object isn\'t resurrected, cycles are collected, and several cleanups can be attached',
        'Cleanups run before the object becomes unreachable',
      ],
      answer: 2,
      explanation: "A finalizer receives the object (resurrecting it for a cycle), only one is allowed, and finalizers in cycles block collection. Neither mechanism is guaranteed to run before exit.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"weak"
)

type T struct{ a, b *int }

func main() {
	x := &T{}
	y := &T{}
	wx1 := weak.Make(x)
	wx2 := weak.Make(x)
	wy := weak.Make(y)
	var zero weak.Pointer[T]
	fmt.Println(wx1 == wx2, wx1 == wy, zero == weak.Make[T](nil))
	fmt.Println(wx1.Value() == x, zero.Value() == nil)
}`,
      answer: 'true false true\ntrue true',
      explanation: "Weak pointers compare equal iff the original pointers were equal. The zero `weak.Pointer` behaves like one made from nil and compares equal to it; its `Value()` is always nil. `x` is still live, so `wx1.Value()` returns it.",
    },
  ],
  exercises: [
    {
      id: 'l6-gc-cleanup-weak-ex1',
      title: 'A cache that doesn\'t keep values alive',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Cache` with `Put(key string, v *Blob)` and `Get(key string) *Blob`. The cache must **not** keep blobs alive: while some other code holds a blob, `Get` returns it; after nobody else references it and a GC has run, `Get` returns nil.",
        "Store `weak.Pointer[Blob]` values in the map. The test holds one blob, drops another, runs `runtime.GC()`, then checks both.",
      ),
      starter: `package main

import (
	"fmt"
	"weak"
)

type Blob struct {
	Name string
	Data [1024]byte
}

type Cache struct {
	m map[string]weak.Pointer[Blob]
}

func NewCache() *Cache { return &Cache{m: map[string]weak.Pointer[Blob]{}} }

// Put remembers v under key without keeping v alive.
func (c *Cache) Put(key string, v *Blob) {
	// TODO
}

// Get returns the blob if it is still alive, else nil.
func (c *Cache) Get(key string) *Blob {
	// TODO
	return nil
}

func main() {
	c := NewCache()
	b := &Blob{Name: "logo"}
	c.Put("logo", b)
	fmt.Println(c.Get("logo") == b)
}`,
      solution: `package main

import (
	"fmt"
	"weak"
)

type Blob struct {
	Name string
	Data [1024]byte
}

type Cache struct {
	m map[string]weak.Pointer[Blob]
}

func NewCache() *Cache { return &Cache{m: map[string]weak.Pointer[Blob]{}} }

// Put remembers v under key without keeping v alive.
func (c *Cache) Put(key string, v *Blob) {
	c.m[key] = weak.Make(v)
}

// Get returns the blob if it is still alive, else nil.
func (c *Cache) Get(key string) *Blob {
	p := c.m[key].Value()
	if p == nil {
		delete(c.m, key)
	}
	return p
}

func main() {
	c := NewCache()
	b := &Blob{Name: "logo"}
	c.Put("logo", b)
	fmt.Println(c.Get("logo") == b)
}`,
      hints: [
        "`weak.Make(v)` creates the weak pointer to store.",
        "A missing key gives the zero `weak.Pointer`, whose `Value()` is nil, so `c.m[key].Value()` handles both cases.",
        "Optionally delete the map entry when `Value()` is nil, so dead entries don't accumulate.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"testing"
)

func TestWeakCache(t *testing.T) {
	c := NewCache()
	kept := &Blob{Name: "kept"}
	c.Put("kept", kept)
	func() {
		dropped := &Blob{Name: "dropped"}
		c.Put("dropped", dropped)
		if c.Get("dropped") != dropped {
			t.Fatal("Get should return a blob that is still referenced")
		}
	}()
	runtime.GC()
	if got := c.Get("kept"); got != kept {
		t.Fatalf("Get(kept) = %v, want the live blob", got)
	}
	if got := c.Get("dropped"); got != nil {
		t.Fatalf("Get(dropped) = %p, want nil: the cache must not keep blobs alive", got)
	}
	if c.Get("missing") != nil {
		t.Fatal("Get of a missing key should be nil")
	}
	runtime.KeepAlive(kept)
}`,
      },
      expectedOutputDescription: '`TestWeakCache` passes.',
    },
  ],
  summary: [
    'runtime.AddCleanup (Go 1.24) runs cleanup(arg) on another goroutine some time after an object becomes unreachable.',
    'The object must not be reachable from the cleanup or arg; pass the underlying resource instead.',
    'Prefer AddCleanup over SetFinalizer: no resurrection, cycles are fine, multiple cleanups, Stop to cancel.',
    'weak.Pointer (Go 1.24) refers to an object without keeping it alive; Value() returns nil once it is collected.',
    'Neither is guaranteed to run or clear promptly (or at all for tiny objects); explicit Close remains the rule.',
  ],
  furtherReading: [
    { title: 'A Guide to the Go Garbage Collector: Finalizers, cleanups, and weak pointers', url: 'https://go.dev/doc/gc-guide#Finalizers_cleanups_and_weak_pointers', kind: 'official' },
    { title: 'runtime.AddCleanup', url: 'https://pkg.go.dev/runtime#AddCleanup', kind: 'package' },
    { title: 'Package weak', url: 'https://pkg.go.dev/weak', kind: 'package' },
    { title: 'Go blog: From unique to cleanups and weak', url: 'https://go.dev/blog/cleanups-and-weak', kind: 'blog' },
  ],
  glossary: ['garbage-collector', 'gc-root', 'weak-pointer', 'runtime-cleanup', 'unique-interning'],
  thinking: {
    model: 'Cleanups and weak pointers let you react to the collector\'s verdict without changing it. A weak pointer looks at an object without keeping it alive; a cleanup runs some time after the object becomes unreachable, if it ever runs. Neither replaces an explicit Close.',
    questions: [
      'Does the program\'s correctness depend on this cleanup running, or is it only a safety net?',
      'Does the cleanup function or its argument reference the object, keeping it reachable forever?',
      'Should this cache keep its values alive, or let them go when nobody else uses them?',
      'Is the object tiny or a constant, so it may never be collected separately?',
    ],
    approach: [
      'Give every resource an explicit Close and make callers use it; add a cleanup only to catch forgotten Closes.',
      'Pass the cleanup only the data it needs (a file descriptor, a handle), never the object itself.',
      'For a cache that should not extend lifetimes, store weak.Pointer values and treat a nil Value() as a miss.',
      'Also remove stale map entries, for example from a cleanup on the value, so the map does not grow without bound.',
    ],
    rulesOfThumb: [
      'Prefer runtime.AddCleanup over SetFinalizer: it cannot resurrect the object, allows several cleanups, and copes with cycles.',
      'Treat cleanup timing as unknown and possibly never, for example at program exit.',
      'Weak pointers to tiny or statically allocated values may never become nil.',
    ],
    misconceptions: [
      { myth: 'A cleanup or finalizer is Go\'s destructor.', reality: 'It runs at an unspecified time on a runtime goroutine, maybe never; deterministic release needs Close or defer.' },
    ],
    models: ['one-owner-per-resource', 'where-is-the-state'],
  },
}
