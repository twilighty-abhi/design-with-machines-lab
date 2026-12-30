import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const traceCode = `package main

import (
	"fmt"
	"sync"
)

var once sync.Once

func setup() {
	fmt.Println("setup")
}

func main() {
	once.Do(setup)
	once.Do(setup)
	fmt.Println("done")
}`

const onceVar = (done: string, m: string, changed = false) => ({
  func: 'package vars',
  vars: [
    { name: 'once.done', type: 'atomic.Bool', value: done, changed },
    { name: 'once.m', type: 'sync.Mutex', value: m, changed },
  ],
})

export const lesson: Lesson = {
  id: 'l4-once',
  moduleId: 'l4-m21-once',
  title: 'Lazy initialization with sync.Once',
  minutes: 12,
  glossary: ['sync-once', 'package-initialization', 'data-race', 'happens-before', 'copylocks'],
  objectives: [
    'Run initialization exactly once, even when many goroutines race to trigger it, with sync.Once',
    'Explain the guarantee Do gives: when any call to Do returns, f has finished',
    'Use sync.OnceFunc, sync.OnceValue and sync.OnceValues (Go 1.21) for cached results',
    'Predict what happens when f panics, calls Do recursively, or when a Once is copied',
  ],
  skills: ['concurrency'],
  intro: md(
    "Many programs have something expensive that should happen once, on first use: parse a config file, compile a regular expression table, open a connection pool. With one goroutine a `nil` check is enough. With many goroutines, two of them can both see `nil` and both initialize, and the ones that read the result may see a half-built value. That is a data race.",
    "`sync.Once` solves exactly this. `once.Do(f)` calls `f` the first time it is called on that `Once` and never again. Every other caller, including ones that arrive while `f` is still running, **waits until `f` has returned**. After that, `Do` is a cheap atomic load.",
    "Go 1.21 added three helpers built on the same idea: `sync.OnceFunc(f)` returns a function that runs `f` once, `sync.OnceValue(f)` caches one result, and `sync.OnceValues(f)` caches a `(value, error)` pair. They are usually the most readable choice for lazily computed values.",
  ),
  analogy: md(
    "Think of the first person into an office each morning turning on the coffee machine. Whoever arrives first does it; anyone who walks in while it is brewing waits at the machine instead of starting a second pot; everyone after that just pours. `sync.Once` is the rule \"first one in starts it, everyone else waits until it is ready\", enforced with a lock on the kitchen door that is only needed until the coffee is made.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'once.Do runs f the first time only',
        code: traceCode,
        steps: [
          {
            line: 8,
            note: 'A `sync.Once` is ready to use as its zero value: `done` is false and its mutex is unlocked. No constructor needed.',
            frames: [onceVar('false', 'unlocked')],
          },
          {
            line: 15,
            note: 'First `once.Do(setup)`. The fast path loads `done` atomically: false. So `Do` takes the slow path and locks `once.m`.',
            frames: [onceVar('false', 'locked', true), { func: 'main', vars: [] }, { func: 'once.Do (slow path)', vars: [{ name: 'f', type: 'func()', value: 'setup' }] }],
          },
          {
            line: 11,
            note: 'Still holding the lock, `Do` checks `done` again (another goroutine could have finished first) and calls `f`. Any other goroutine calling `Do` now would block on the mutex until `setup` returns.',
            frames: [onceVar('false', 'locked'), { func: 'main', vars: [] }, { func: 'once.Do (slow path)', vars: [{ name: 'f', type: 'func()', value: 'setup' }] }, { func: 'setup', vars: [] }],
            output: 'setup\n',
          },
          {
            line: 15,
            note: '`setup` returned. Only **now** does `Do` store `done = true` (a deferred store), then unlock. Setting `done` after `f` finishes is what makes waiting callers see a fully initialized result.',
            frames: [onceVar('true', 'unlocked', true), { func: 'main', vars: [] }],
            output: 'setup\n',
          },
          {
            line: 16,
            note: 'Second `once.Do(setup)`: the atomic load sees `done == true` and returns at once. `setup` is not called, and the mutex is not touched.',
            frames: [onceVar('true', 'unlocked'), { func: 'main', vars: [] }],
            output: 'setup\n',
          },
          {
            line: 17,
            note: 'The program prints `done`. `setup` ran exactly once.',
            frames: [onceVar('true', 'unlocked'), { func: 'main', vars: [] }],
            output: 'setup\ndone\n',
          },
        ],
      },
    },
    caption: md(
      "A single-goroutine trace of `sync.Once`. The fields `done` (an `atomic.Bool`) and `m` (a `Mutex`) are the real unexported fields in Go 1.27's `sync/once.go`, an implementation detail shown to explain the cost: after the first call, `Do` is one atomic load. The \"package vars\" box stands for package-level variables.",
    ),
  },
  internals: md(
    "### Documented guarantees",
    "- `Do(f)` calls `f` if and only if `Do` is being called for the first time on this `Once`, even if a different `f` is passed later. A new `Once` is needed for each thing you want to run once.\n- **No call to `Do` returns until the one call to `f` has returned.** In memory-model terms, the return from `f` *synchronizes before* the return of every `once.Do(f)`. So whatever `f` wrote is safely visible to every goroutine that passed through `Do`, with no extra locking.\n- If `f` panics, `Do` considers it to have returned: later calls do **not** call `f` again.\n- If `f` itself calls `Do` on the same `Once`, it deadlocks.\n- A `Once` must not be copied after first use.",
    "### The helpers (Go 1.21)",
    "- `sync.OnceFunc(f func()) func()`\n- `sync.OnceValue[T](f func() T) func() T`\n- `sync.OnceValues[T1, T2](f func() (T1, T2)) func() (T1, T2)`",
    "Each returns a function that calls `f` once and then replays the outcome. They differ from `Once.Do` on panics: **if `f` panics, the returned function panics with the same value on every call**, instead of silently doing nothing.",
    "### gc implementation detail",
    "`Once` is a struct `{ done atomic.Bool; m Mutex }`. `Do` is a small inlinable fast path: `if !o.done.Load() { o.doSlow(f) }`. The slow path locks `m`, re-checks `done`, calls `f`, and stores `done = true` only after `f` returns. A tempting shortcut, `if o.done.CompareAndSwap(false, true) { f() }`, would be wrong: the losers of the CAS would return before `f` finished and could read a half-initialized value. The source of `sync/once.go` has a comment explaining exactly this.",
  ),
  deepDive: md(
    "### Package-level var vs Once",
    "Package-level variables are initialized before `main` runs, in dependency order, on a single goroutine. If the value is cheap and always needed, `var table = buildTable()` is simpler than `Once`. Reach for `Once` when the work is expensive, might not be needed at all, or depends on something only known at run time (flags, environment).",
    "### Once that can fail",
    "`Once` never retries. If initialization can fail and you want callers to see the error, use `OnceValues`:",
    fence(`var loadConfig = sync.OnceValues(func() (*Config, error) {
	return parseConfig("app.toml")
})

func handler() error {
	cfg, err := loadConfig() // every caller gets the same cfg, err
	if err != nil {
		return err
	}
	_ = cfg
	return nil
}`),
    "If you need \"retry until it succeeds once\", `Once` is the wrong tool: guard a `done` flag and the value with a `Mutex` yourself, and only set `done` after success.",
    "### Once inside a struct",
    "Embedding a `sync.Once` field in a struct gives per-instance lazy initialization (for example a client that dials on first use). The struct must then be used through a pointer and never copied; `go vet`'s `copylocks` check reports copies of values containing a `Once`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strconv"
	"sync"
)

type Config struct {
	DSN string
}

var (
	cfgOnce sync.Once
	cfg     *Config
)

func GetConfig() *Config {
	cfgOnce.Do(func() {
		fmt.Println("loading config")
		cfg = &Config{DSN: "postgres://localhost/app"}
	})
	return cfg
}

var port = sync.OnceValue(func() int {
	fmt.Println("computing port")
	return 8080
})

var parsed = sync.OnceValues(func() (int, error) {
	return strconv.Atoi("12x")
})

func main() {
	var wg sync.WaitGroup
	for range 5 {
		wg.Go(func() {
			_ = GetConfig()
		})
	}
	wg.Wait()
	fmt.Println(GetConfig().DSN)

	fmt.Println(port(), port())

	for range 2 {
		n, err := parsed()
		fmt.Println(n, err)
	}
}`,
    expectedOutput: `loading config
postgres://localhost/app
computing port
8080 8080
0 strconv.Atoi: parsing "12x": invalid syntax
0 strconv.Atoi: parsing "12x": invalid syntax`,
  },
  walkthrough: [
    { lines: [13, 24], text: "The classic pattern: a package-level `sync.Once` guards a package-level pointer. `GetConfig` calls `cfgOnce.Do` every time; only the first call runs the closure." },
    { lines: [26, 33], text: "The Go 1.21 helpers. `sync.OnceValue` wraps a function returning one value; `sync.OnceValues` wraps one returning two, typically `(T, error)`. Both are ordinary package-level variables of function type." },
    { lines: [36, 42], text: "Five goroutines (started with `wg.Go`, added in Go 1.25) race to call `GetConfig`. Exactly one runs the initializer; the others wait inside `Do` until it returns, so `loading config` prints once and everyone sees the finished `cfg`." },
    { lines: [43, 43], text: "After `wg.Wait()`, `GetConfig` is just an atomic load plus a pointer read." },
    { lines: [45, 45], text: "Both calls to `port()` are evaluated before `Println` runs: the first prints `computing port` and returns 8080, the second returns the cached 8080." },
    { lines: [47, 50], text: "`parsed` ran `strconv.Atoi` once. The error is cached too: the second call returns the same `(0, err)` without parsing again. `Once`-style helpers never retry." },
  ],
  mistakes: [
    {
      title: 'Declaring the Once inside the function',
      wrong: `func GetConfig() *Config {
	var once sync.Once // a fresh Once on every call
	once.Do(load)
	return cfg
}`,
      right: `var once sync.Once

func GetConfig() *Config {
	once.Do(load)
	return cfg
}`,
      explanation: "A `Once` only remembers what happened to **itself**. A local `Once` is new on every call, so `load` runs every time (and concurrently, racing on `cfg`). The `Once` must live as long as the thing it guards: package level, or a field of a long-lived struct.",
    },
    {
      title: 'Calling Do again from inside f',
      wrong: `var once sync.Once

func initAll() {
	fmt.Println("init")
	once.Do(initAll) // re-entrant call
}`,
      explanation: md(
        "`f` runs while `Do` holds the `Once`'s internal mutex. A nested `Do` on the same `Once` sees `done == false`, tries to take the mutex, and waits for itself forever. With no other goroutines the runtime reports:",
        fence(`init
fatal error: all goroutines are asleep - deadlock!

goroutine 1 [sync.Mutex.Lock]:
...
sync.(*Once).doSlow(...)`, 'text'),
        "Keep `f` free of calls that can lead back to the same `Once`.",
      ),
    },
    {
      title: 'Copying a struct that contains a Once',
      wrong: `type Client struct {
	once sync.Once
	conn string
}

func (c Client) Conn() string { // value receiver: c is a copy
	c.once.Do(func() { c.conn = dial() })
	return c.conn
}`,
      right: `func (c *Client) Conn() string {
	c.once.Do(func() { c.conn = dial() })
	return c.conn
}`,
      explanation: md(
        "With a value receiver every call gets a fresh copy of `once`, so `dial` runs on every call and its result is stored only in the copy, never in the real `Client`. `go vet` reports it (recorded output; `play` is the module name of the program):",
        fence(`main.go:15:9: Conn passes lock by value: play.Client contains sync.Once contains sync.noCopy`, 'text'),
        "Use pointer receivers for types that contain `sync` values.",
      ),
    },
    {
      title: 'Expecting Once to retry after a failure',
      wrong: `once.Do(func() {
	db, err = connect() // fails the first time
})
// later: once.Do(...) again hoping to reconnect — never runs`,
      explanation: "`Do` marks itself done when `f` returns, success or not (and even when `f` panics). If initialization can fail transiently and should be retried, `Once` is the wrong primitive; protect a value and a `ready` flag with a `Mutex`, and only set `ready` after success. If a failure is final, `OnceValues` returning `(T, error)` hands the same error to every caller.",
    },
  ],
  bestPractices: [
    "Prefer `sync.OnceValue` / `sync.OnceValues` (Go 1.21) for lazily computed values; they keep the cached value and the `Once` together and cannot be misused by forgetting to call `Do`.",
    "Keep the `Once` next to the data it guards (same package var block or same struct) and give it the same lifetime.",
    "Never copy a value that contains a `sync.Once`; use pointer receivers and let `go vet` check you.",
    "Use plain package-level initialization when the value is cheap and always needed; use `Once` for expensive or optional work.",
    "Keep `f` short and non-reentrant; everyone else is blocked while it runs.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`f` panics on the first call. What does this program print?',
      code: `package main

import (
	"fmt"
	"sync"
)

var once sync.Once

func main() {
	func() {
		defer func() { fmt.Println("recovered:", recover()) }()
		once.Do(func() { panic("boom") })
	}()
	once.Do(func() { fmt.Println("second") })
	fmt.Println("end")
}`,
      answer: `recovered: boom
end`,
      explanation: "If `f` panics, `Do` treats it as having returned and marks itself done. The panic propagates out of `Do` and is recovered; the second `Do` does nothing, so `second` is never printed.",
    },
    {
      kind: 'predict',
      prompt: 'How many times does the counter increase?',
      code: `package main

import (
	"fmt"
	"sync"
)

var calls int

var next = sync.OnceValue(func() int {
	calls++
	return calls * 10
})

func main() {
	fmt.Println(next(), next(), next())
	fmt.Println(calls)
}`,
      answer: `10 10 10
1`,
      explanation: "`OnceValue` runs the function on the first call and returns the cached `10` afterwards; `calls` is incremented once.",
    },
    {
      kind: 'mcq',
      prompt: 'Goroutine A calls `once.Do(load)` and `load` takes 2 seconds. Goroutine B calls `once.Do(load)` 1 second later. What does B do?',
      options: [
        'Returns immediately; load is already running',
        'Blocks until A\'s call to load returns, then returns without calling load',
        'Calls load a second time because the first call has not finished',
        'Panics because Do is already in progress',
      ],
      answer: 1,
      explanation: "No call to `Do` returns until `f` has returned. B waits on the internal mutex and then sees `done == true`. That waiting is the whole point: B can safely use whatever `load` initialized.",
    },
    {
      kind: 'findbug',
      prompt: 'This cache reloads the file on every request. Click the line that causes it.',
      code: `var data []byte

func Data() []byte {
	var once sync.Once
	once.Do(func() {
		data, _ = os.ReadFile("big.json")
	})
	return data
}`,
      bugLines: [4],
      explanation: "The `Once` is a local variable, so a fresh one is created on every call. Move `var once sync.Once` to package level (or use `var Data = sync.OnceValue(...)`).",
    },
  ],
  exercises: [
    {
      id: 'l4-once-ex1',
      title: 'Load settings exactly once',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`loadSettings` is expensive and must run **at most once**. Implement `Setting(key string) string` so that it returns the value for `key` from the loaded settings, loading them on first use.",
        "`Setting` is called from many goroutines at the same time. The test calls it from 100 goroutines and checks that every call got the right value and that `loadSettings` ran exactly once. Use `sync.Once` or `sync.OnceValue`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync/atomic"
)

var loads atomic.Int32

func loadSettings() map[string]string {
	loads.Add(1)
	return map[string]string{"region": "eu-west-1", "tier": "gold"}
}

// Setting returns the setting for key, loading all settings on first use.
// It must be safe for concurrent use and call loadSettings only once.
func Setting(key string) string {
	// TODO
	return ""
}

func main() {
	fmt.Println(Setting("region"), Setting("tier"), loads.Load())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

var loads atomic.Int32

func loadSettings() map[string]string {
	loads.Add(1)
	return map[string]string{"region": "eu-west-1", "tier": "gold"}
}

var settings = sync.OnceValue(loadSettings)

// Setting returns the setting for key, loading all settings on first use.
// It must be safe for concurrent use and call loadSettings only once.
func Setting(key string) string {
	return settings()[key]
}

func main() {
	fmt.Println(Setting("region"), Setting("tier"), loads.Load())
}`,
      hints: [
        "You need a package-level variable that remembers whether loading happened; a local one would be new on every call.",
        "`var settings = sync.OnceValue(loadSettings)` gives you a function that returns the same map every time.",
        "`Setting` then becomes a one-liner: `return settings()[key]`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestSettingOnce(t *testing.T) {
	var wg sync.WaitGroup
	got := make([]string, 100)
	for i := range 100 {
		wg.Go(func() {
			if i%2 == 0 {
				got[i] = Setting("region")
			} else {
				got[i] = Setting("tier")
			}
		})
	}
	wg.Wait()
	for i, v := range got {
		want := "eu-west-1"
		if i%2 == 1 {
			want = "gold"
		}
		if v != want {
			t.Fatalf("call %d: got %q, want %q", i, v, want)
		}
	}
	if n := loads.Load(); n != 1 {
		t.Fatalf("loadSettings ran %d times, want 1", n)
	}
}`,
      },
      expectedOutputDescription: '`TestSettingOnce` passes.',
    },
    {
      id: 'l4-once-ex2',
      title: 'Fix the client that dials on every call',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Client.Conn` is supposed to dial lazily, once per client, and reuse the connection afterwards. Instead `dial` runs on every call, so each call returns a new connection (`conn-1`, then `conn-2`, ...). Find and fix the bug without removing the `sync.Once`.",
        "The test calls `Conn` three times on one client and expects `conn-1` each time with exactly one dial.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

var dials int

func dial() string {
	dials++
	return fmt.Sprintf("conn-%d", dials)
}

type Client struct {
	once sync.Once
	conn string
}

func (c Client) Conn() string {
	c.once.Do(func() { c.conn = dial() })
	return c.conn
}

func main() {
	c := &Client{}
	fmt.Println(c.Conn(), c.Conn(), dials)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

var dials int

func dial() string {
	dials++
	return fmt.Sprintf("conn-%d", dials)
}

type Client struct {
	once sync.Once
	conn string
}

func (c *Client) Conn() string {
	c.once.Do(func() { c.conn = dial() })
	return c.conn
}

func main() {
	c := &Client{}
	fmt.Println(c.Conn(), c.Conn(), dials)
}`,
      hints: [
        "Look at the receiver of `Conn`. What does the method operate on?",
        "A value receiver gets a copy of the struct, including a fresh copy of `once` and `conn`; both changes are lost when the method returns.",
        "Change the receiver to `*Client`. `go vet` would have flagged this as \"passes lock by value\".",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestConnOnce(t *testing.T) {
	dials = 0
	c := &Client{}
	for i := range 3 {
		if got := c.Conn(); got != "conn-1" {
			t.Fatalf("call %d: Conn() = %q, want %q", i+1, got, "conn-1")
		}
	}
	if dials != 1 {
		t.Fatalf("dial ran %d times, want 1", dials)
	}
}`,
      },
      expectedOutputDescription: '`TestConnOnce` passes.',
    },
  ],
  summary: [
    'once.Do(f) runs f the first time only; every concurrent caller waits until f has returned.',
    'The return from f synchronizes before every Do returns, so the initialized data is safely visible without extra locks.',
    'sync.OnceFunc, OnceValue and OnceValues (Go 1.21) wrap the pattern and cache results, including errors.',
    'Once never retries: a panic or error in f still counts as done (the helpers re-panic on every call).',
    'Keep the Once at package level or in a long-lived struct, never copy it, and never call Do re-entrantly.',
  ],
  furtherReading: [
    { title: 'sync.Once', url: 'https://pkg.go.dev/sync#Once', kind: 'package' },
    { title: 'sync.OnceValue', url: 'https://pkg.go.dev/sync#OnceValue', kind: 'package' },
    { title: 'The Go Memory Model: Once', url: 'https://go.dev/ref/mem#once', kind: 'spec' },
    { title: 'Go 1.21 release notes (sync)', url: 'https://go.dev/doc/go1.21#syncpkgsync', kind: 'official' },
  ],
  thinking: {
    model: '`sync.Once` is a gate that opens exactly once: the first caller runs f, everyone else waits at the gate until f is done, and afterwards everyone walks straight through. It remembers that f ran, not whether f succeeded.',
    questions: [
      'Does the Once live as long as the thing it initializes (package variable or struct field, not a local)?',
      'If initialization fails, should later callers retry or get the same failure?',
      'Do callers need a value or an error back, so `OnceValue` or `OnceValues` fits better than a side effect?',
      'Could f, directly or indirectly, call Do on the same Once?',
    ],
    approach: [
      'Decide whether the outcome, failures included, is cached forever.',
      'For a value or a (value, error) pair, store a `sync.OnceValue` or `sync.OnceValues` function in a package variable or struct field.',
      'For retry-on-failure, use a mutex and a ready flag set only on success instead of Once.',
      'Keep f free of calls back into the same Once, and never copy a struct holding a Once after first use.',
    ],
    rulesOfThumb: [
      'A Once declared inside the function that uses it runs every time; it has to outlive the calls.',
      'Prefer `OnceValue`/`OnceValues` over a Once plus separate variables; the result travels with the gate.',
      'Initialization that can fail and needs config is often clearer as explicit construction in main than as a hidden Once.',
    ],
    misconceptions: [
      {
        myth: 'Once tries again if f panics or returns an error.',
        reality: 'Do marks itself done when f returns or panics, so f never runs again; the `OnceFunc`/`OnceValue` helpers instead re-panic with the same value on every call.',
      },
    ],
    models: ['invariants-first', 'zero-value-useful'],
  },
}
