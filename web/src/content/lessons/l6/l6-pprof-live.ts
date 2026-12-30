import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const leakyStarter = `package main

import "fmt"

func fetch(i int) int { return i * i }

// firstResult asks three replicas and returns the first answer.
func firstResult() int {
	ch := make(chan int)
	for i := 1; i <= 3; i++ {
		go func() { ch <- fetch(i) }()
	}
	return <-ch
}

func main() {
	v := firstResult()
	fmt.Println(v == 1 || v == 4 || v == 9)
}`

export const lesson: Lesson = {
  id: 'l6-pprof-live',
  moduleId: 'l6-m11-pprof',
  title: 'Profiling live services',
  minutes: 16,
  glossary: ['pprof', 'heap-profile', 'goroutineleak-profile', 'goroutine-leak'],
  objectives: [
    'Expose net/http/pprof safely, on a private listener rather than the public mux',
    'Fetch CPU, heap, goroutine and trace data from a running service',
    'Enable and read block and mutex profiles, and know which side of a lock each one blames',
    'Find leaked goroutines with the goroutineleak profile (generally available in Go 1.27)',
  ],
  skills: ['performance', 'production', 'concurrency'],
  intro: md(
    "Many performance problems only appear in production: real traffic, real data sizes, real contention. Go's answer is that profiling is cheap enough to leave **compiled in**. Importing `net/http/pprof` registers HTTP handlers under `/debug/pprof/` that collect a profile on demand, and `go tool pprof` can fetch straight from that URL.",
    "Those handlers are a powerful debugging interface, so they need the same care as any admin endpoint. This lesson covers how to expose them safely, the profiles that matter for services (CPU, heap, goroutine, block, mutex) and Go 1.27's **goroutineleak** profile, which uses the garbage collector to find goroutines that can never wake up.",
  ),
  analogy: md(
    "`net/http/pprof` is the diagnostic port on a car. A mechanic can plug in while the engine runs and read live data without taking anything apart. You wouldn't put that port on the outside of the car where anyone walking past can plug in; it goes under the dashboard, reachable only by people you let in.",
  ),
  internals: md(
    "### What the import does",
    "`import _ \"net/http/pprof\"` runs an `init` that registers handlers on **`http.DefaultServeMux`**: `/debug/pprof/` (index plus every named profile), `/debug/pprof/profile` (CPU), `/debug/pprof/trace`, `/debug/pprof/cmdline` and `/debug/pprof/symbol`. If your public server also uses `DefaultServeMux` (for example `http.ListenAndServe(\":8080\", nil)`), the profiler is now on the internet. Serve the public API from its own mux, and the default mux only on a private address:",
    fence(`import _ "net/http/pprof"

func main() {
	go func() {
		// Profiling endpoints: loopback only, reach via SSH tunnel or a sidecar.
		log.Println(http.ListenAndServe("localhost:6060", nil))
	}()

	api := http.NewServeMux() // public routes only
	api.HandleFunc("GET /orders", listOrders)
	log.Fatal(http.ListenAndServe(":8080", api))
}`),
    "### Fetching profiles",
    fence(`go tool pprof http://localhost:6060/debug/pprof/profile?seconds=30   # CPU, 30 s
go tool pprof http://localhost:6060/debug/pprof/heap                # in-use heap
go tool pprof http://localhost:6060/debug/pprof/allocs
curl -s 'http://localhost:6060/debug/pprof/goroutine?debug=2'        # all stacks, panic format
curl -o trace.out 'http://localhost:6060/debug/pprof/trace?seconds=5'`, 'text'),
    "Query parameters (from the package docs): `debug=N` returns text instead of protobuf; `gc=1` runs a GC before a heap profile; `seconds=N` on cumulative profiles (allocs, block, goroutine, goroutineleak, heap, mutex, threadcreate) returns a **delta** over that window. A CPU profile request blocks for its duration, and only one can run at a time.",
    "### Block and mutex profiles",
    "Both are **off by default** because they add overhead to every blocking event. Turn them on in `main` with `runtime.SetBlockProfileRate(rate)` (sample about one event per `rate` ns blocked; 1 = all) and `runtime.SetMutexProfileFraction(rate)` (report 1/rate contention events). In tests, `go test -blockprofile` and `-mutexprofile` do it for you. Recorded from a parallel benchmark where every goroutine updates one mutex-guarded map:",
    fence(`$ go test -bench=. -run='^$' -mutexprofile mutex.out -blockprofile block.out
BenchmarkRecord-16    10175223    135.7 ns/op

$ go tool pprof -top stats.test mutex.out
Type: delay
      flat  flat%   sum%        cum   cum%
    17.10s 99.90% 99.90%     17.10s 99.93%  sync.(*Mutex).Unlock
         0     0% 99.90%     17.11s   100%  example.com/stats.(*Registry).Record

$ go tool pprof -top stats.test block.out
Type: delay
      flat  flat%   sum%        cum   cum%
    17.55s 85.39% 85.39%     17.55s 85.39%  sync.(*Mutex).Lock (inline)
     1.50s  7.31% 92.70%      1.50s  7.31%  runtime.chanrecv1
     1.50s  7.30%   100%      1.50s  7.30%  sync.(*WaitGroup).Wait
         0     0%   100%     17.55s 85.39%  example.com/stats.(*Registry).Record`, 'text'),
    "The **block** profile charges delay to the **waiters**, at `Lock`, and also covers channels, `select`, `WaitGroup` and `Cond`. The **mutex** profile charges it to the **holder**, at the `Unlock` that ended the critical section: it answers \"whose critical section is too long?\". Here both point at `Record`, which normalizes the key while holding the lock; moving that work before `Lock` shortens the critical section. Delay totals exceed wall time because 16 goroutines wait in parallel.",
    "### goroutineleak (Go 1.27)",
    "A goroutine blocked on a channel, mutex or `Cond` that **no runnable goroutine can reach** can never wake up. The runtime finds such goroutines during a special GC cycle and reports their stacks. This was a `GOEXPERIMENT` in Go 1.26 and is generally available in 1.27 as `pprof.Lookup(\"goroutineleak\")` and `/debug/pprof/goroutineleak`. Per the release notes it detects a large class of leaks, not all: if the channel is reachable from a global or from a running goroutine's locals, the goroutine is not reported. The ordinary `goroutine` profile still shows every goroutine, leaked or merely waiting.",
  ),
  deepDive: md(
    "### Continuous profiling",
    "Instead of fetching profiles by hand during an incident, many teams scrape `/debug/pprof/profile?seconds=10` and `/debug/pprof/heap` from every replica every minute and store them. Then \"what changed after Tuesday's deploy?\" is a `-diff_base` between two stored profiles. The CPU profiler's overhead at 100 Hz is small, but measure it for your workload before enabling it everywhere.",
    "### Protecting the endpoints",
    "- Bind to `localhost` or an internal interface, or wrap the handlers in your auth middleware on an admin mux: `adminMux.Handle(\"/debug/pprof/\", http.HandlerFunc(pprof.Index))` plus `Profile`, `Trace`, `Symbol` and `Cmdline` (see the package docs).\n- `cmdline` exposes command-line flags, which sometimes contain secrets; goroutine dumps and labels expose internal names.\n- `profile?seconds=` and `trace?seconds=` hold a request open and cost CPU; rate-limit them.",
    "### Labels in goroutine dumps",
    "Since Go 1.27 (for modules whose `go` line is 1.27+), tracebacks include `runtime/pprof` goroutine labels in each goroutine's header line, so a `goroutine?debug=2` dump shows which request a stuck goroutine was serving. `GODEBUG=tracebacklabels=0` turns that off.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"fmt"
	"net/http"
	"net/http/httptest"
	_ "net/http/pprof"
	"strings"
	"time"
)

func fetch(i int) int { return i * i }

// firstResult starts three workers but reads only one result.
func firstResult() int {
	ch := make(chan int)
	for i := 1; i <= 3; i++ {
		go func() { ch <- fetch(i) }()
	}
	return <-ch
}

func get(path string) string {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", path, nil)
	http.DefaultServeMux.ServeHTTP(rec, req)
	return rec.Body.String()
}

func main() {
	for range 5 {
		firstResult()
	}

	index := get("/debug/pprof/")
	for _, name := range []string{"goroutine", "goroutineleak", "heap", "block", "mutex"} {
		fmt.Printf("index lists %s: %v\\n", name, strings.Contains(index, ">"+name+"<"))
	}

	var body string
	for range 100 {
		body = get("/debug/pprof/goroutineleak?debug=1")
		if strings.HasPrefix(body, "goroutineleak profile: total 10\\n") {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	first, _, _ := bufio.NewReader(strings.NewReader(body)).ReadLine()
	fmt.Println(string(first))
	fmt.Println("blamed:", strings.Contains(body, "main.firstResult.func1"))
}`,
    expectedOutput: `index lists goroutine: true
index lists goroutineleak: true
index lists heap: true
index lists block: true
index lists mutex: true
goroutineleak profile: total 10
blamed: true`,
  },
  walkthrough: [
    { lines: [8, 8], text: "The blank import registers the `/debug/pprof/` handlers on `http.DefaultServeMux` in its `init` function." },
    { lines: [15, 22], text: "The bug: three workers send on an unbuffered channel, but only one value is received. The other two goroutines block on `ch <-` forever. Five calls leak ten goroutines." },
    { lines: [24, 29], text: "The sandbox has no network, so the program calls the mux in-process with `httptest`. In a service you would use `go tool pprof` or `curl` against the private listener." },
    { lines: [36, 39], text: "The index page lists every profile, including Go 1.27's `goroutineleak`." },
    { lines: [41, 48], text: "Requesting `goroutineleak` triggers a leak-detecting GC cycle. The loop retries briefly because the workers must have actually blocked before they can be detected." },
    { lines: [49, 51], text: "The report finds all ten and attributes them to the closure in `firstResult` (`main.firstResult.func1`). The stack lines contain addresses, so only the header and a check are printed." },
  ],
  mistakes: [
    {
      title: 'Profiling endpoints on the public server',
      wrong: `import _ "net/http/pprof"

http.HandleFunc("/api/orders", listOrders)
log.Fatal(http.ListenAndServe(":8080", nil)) // DefaultServeMux`,
      right: `go http.ListenAndServe("localhost:6060", nil) // pprof, private

api := http.NewServeMux()
api.HandleFunc("/api/orders", listOrders)
log.Fatal(http.ListenAndServe(":8080", api))`,
      explanation: "The blank import adds `/debug/pprof/` to `DefaultServeMux`. Serving that mux publicly exposes command lines, stack dumps, and a free way to make your server burn CPU with 60-second profile requests.",
    },
    {
      title: 'Reading an empty block or mutex profile',
      explanation: "Both profiles record nothing until you enable them with `runtime.SetBlockProfileRate` and `runtime.SetMutexProfileFraction`. An empty profile means \"not enabled\", not \"no contention\". Enable them at startup (a block rate of, say, 10000 ns and a mutex fraction of 100 keep overhead low) so the data exists when you need it.",
    },
    {
      title: 'Expecting goroutineleak to catch every stuck goroutine',
      wrong: `var jobs = make(chan Job) // global

go func() { jobs <- j }() // nobody ever receives`,
      explanation: "Leak detection relies on reachability. Because `jobs` is a global, some future code *could* receive from it, so the runtime cannot prove the goroutine is stuck and won't report it. Use the `goroutine` profile (and goroutine counts over time) for these cases.",
    },
  ],
  bestPractices: [
    "Serve `/debug/pprof/` on a private listener or behind auth on an admin mux, never on the public mux.",
    "Enable block and mutex profiling at startup with modest rates so the data is there during an incident.",
    "Use block for \"who waits\" and mutex for \"whose critical section is too long\".",
    "Check `goroutineleak` and goroutine counts after load tests; a steadily rising count is a leak.",
    "Store periodic profiles so you can diff before and after a deploy.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A service calls `http.ListenAndServe(":8080", nil)` and a dependency does `import _ "net/http/pprof"`. What is the consequence?',
      options: [
        'Nothing; pprof handlers are only active when GODEBUG=pprof=1',
        'The profiling endpoints are served publicly on port 8080',
        'The service fails to start because of a duplicate route',
        'pprof is served on port 6060 automatically',
      ],
      answer: 1,
      explanation: "The import registers handlers on `DefaultServeMux`, and passing `nil` to `ListenAndServe` serves exactly that mux. Use a separate mux for public traffic.",
    },
    {
      kind: 'mcq',
      prompt: 'The mutex profile puts most delay on `sync.(*Mutex).Unlock` in `(*Cache).Refresh`. What does that tell you?',
      options: [
        '`Refresh` waits a long time to acquire the lock',
        '`Refresh` holds the lock for a long time while other goroutines wait for it',
        '`Unlock` is slow and should be replaced with atomics',
        'The mutex was unlocked twice',
      ],
      answer: 1,
      explanation: "The mutex profile attributes contention to the end of the critical section that caused it, i.e. the holder. Shorten `Refresh`'s critical section. The block profile would show the waiters at `Lock`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which goroutine will the goroutineleak profile report?',
      options: [
        'One sleeping in `time.Sleep(time.Hour)`',
        'One blocked sending on a local unbuffered channel that no other goroutine references',
        'One blocked receiving from a global channel nobody sends on',
        'One spinning in an infinite `for {}` loop',
      ],
      answer: 1,
      explanation: "Only goroutines blocked on a primitive that is unreachable from any runnable goroutine are provably stuck. A global channel stays reachable; sleeping and spinning goroutines are not blocked on a concurrency primitive.",
    },
    {
      kind: 'findbug',
      prompt: 'This worker pool leaks a goroutine every time `ctx` is cancelled early. Click the line where the goroutine gets stuck.',
      code: `func search(ctx context.Context, q string) (Result, error) {
	ch := make(chan Result)
	go func() {
		ch <- slowSearch(q)
	}()
	select {
	case r := <-ch:
		return r, nil
	case <-ctx.Done():
		return Result{}, ctx.Err()
	}
}`,
      bugLines: [4],
      explanation: "If `ctx` is done first, nobody ever receives from `ch`, so the send blocks forever. Make the channel buffered (`make(chan Result, 1)`) so the send always completes.",
    },
  ],
  exercises: [
    {
      id: 'l6-pprof-live-ex1',
      title: 'Plug the goroutine leak',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`firstResult` asks three replicas and returns the first answer. The goroutineleak profile from production shows thousands of goroutines stuck in `main.firstResult.func1`.",
        "Fix it so the slower workers can always finish, while still returning the first result. The test calls it five times, then asks the `goroutineleak` profile and checks that all workers exit.",
      ),
      starter: leakyStarter,
      solution: leakyStarter.replace('ch := make(chan int)', 'ch := make(chan int, 3) // room for every worker'),
      hints: [
        "Where do the two losing workers block, and who would ever unblock them?",
        "A send on an unbuffered channel needs a receiver. A buffered channel accepts the send without one, up to its capacity.",
        "Give the channel a buffer of 3, one slot per worker: `make(chan int, 3)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"fmt"
	"runtime"
	"runtime/pprof"
	"testing"
	"time"
)

// leaked runs leak detection and returns the number of leaked goroutines.
func leaked() int {
	var buf bytes.Buffer
	pprof.Lookup("goroutineleak").WriteTo(&buf, 1)
	var n int
	fmt.Sscanf(buf.String(), "goroutineleak profile: total %d", &n)
	return n
}

func TestFirstResultDoesNotLeak(t *testing.T) {
	base := runtime.NumGoroutine()
	for range 5 {
		switch v := firstResult(); v {
		case 1, 4, 9:
		default:
			t.Fatalf("firstResult() = %d, want 1, 4 or 9", v)
		}
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if n := leaked(); n > 0 {
			t.Fatalf("goroutineleak profile reports %d leaked goroutines", n)
		}
		if runtime.NumGoroutine() <= base {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("%d goroutines still running after 2s", runtime.NumGoroutine()-base)
}`,
      },
      expectedOutputDescription: '`TestFirstResultDoesNotLeak` passes: no leaked goroutines and all workers exit.',
    },
  ],
  summary: [
    'import _ "net/http/pprof" registers /debug/pprof/ on DefaultServeMux; serve it only privately.',
    'go tool pprof can fetch directly from the endpoints; seconds=N gives CPU windows or deltas.',
    'Block and mutex profiles are off until enabled; block blames waiters, mutex blames holders.',
    'goroutineleak (GA in Go 1.27) uses GC reachability to find goroutines that can never wake.',
    'It can\'t see leaks on globally reachable channels, so also watch goroutine counts.',
  ],
  furtherReading: [
    { title: 'Package net/http/pprof', url: 'https://pkg.go.dev/net/http/pprof', kind: 'package' },
    { title: 'Package runtime/pprof', url: 'https://pkg.go.dev/runtime/pprof', kind: 'package' },
    { title: 'Go 1.27 release notes (goroutine leak profile)', url: 'https://go.dev/doc/go1.27', kind: 'official' },
    { title: 'Go Diagnostics', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
  ],
  thinking: {
    model: 'Production is where the real problem lives, so the profiler must already be there when it happens. Keep profiling endpoints on a private listener, always ready, and collect a profile while the bad behaviour is happening.',
    questions: [
      'Can I reach pprof on this service without exposing it to the internet?',
      'Is the symptom high CPU, high memory, many goroutines, or waiting on locks and channels?',
      'Are block and mutex profiling enabled, and at what rate, given that they are off by default?',
      'Which side of a contended lock does each profile blame?',
    ],
    approach: [
      'Mount net/http/pprof handlers on a separate server bound to localhost or an internal port, not the public mux.',
      'Map the symptom to a profile: CPU for burn, heap for memory, goroutine for pile-ups, block and mutex for waiting, a short trace for latency puzzles.',
      'Capture during the incident, and capture a baseline when healthy for comparison.',
      'For leaks, take goroutine profiles minutes apart and look for stacks whose counts only grow.',
    ],
    rulesOfThumb: [
      'Never import net/http/pprof into a binary whose DefaultServeMux is public; it registers handlers there.',
      'The block profile blames the goroutines that waited; the mutex profile blames the code that held the lock and released it late.',
      'Set block and mutex sampling rates modestly in production; full sampling adds overhead.',
      'A goroutine count that rises with traffic and never falls is the clearest leak signal you will get.',
    ],
    misconceptions: [
      { myth: 'An empty mutex profile means there is no lock contention.', reality: 'Mutex and block profiling are disabled until you set a rate, so an empty profile may just mean nothing was recorded.' },
    ],
    models: ['measure-before-optimizing', 'think-like-an-attacker', 'find-the-bottleneck'],
  },
}
