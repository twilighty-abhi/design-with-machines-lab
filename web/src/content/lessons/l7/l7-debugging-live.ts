import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-debugging-live',
  moduleId: 'l7-m24-production-debugging',
  title: 'Debugging a running service',
  minutes: 16,
  glossary: ['pprof', 'heap-profile', 'execution-trace', 'flight-recorder', 'goroutineleak-profile', 'goroutine-leak'],
  objectives: [
    'Read a goroutine dump and recognize the common blocked states',
    'Expose net/http/pprof safely and know which endpoint answers which question',
    'Find leaked goroutines with the goroutineleak profile (Go 1.27)',
    'Capture the moments before a problem with the runtime/trace flight recorder',
  ],
  skills: ['production', 'performance', 'concurrency'],
  intro: md(
    "Production bugs rarely reproduce on a laptop. Latency creeps up after three days, memory grows only under real traffic, one request in ten thousand hangs. You need to look **inside the running process** without restarting it, because a restart destroys the evidence.",
    "Go is unusually good at this. Every goroutine's stack can be dumped at any time, the runtime keeps CPU, heap, block and mutex profiles you can fetch over HTTP, and since Go 1.25 a **flight recorder** keeps the last few seconds of execution trace in memory so you can save it at the moment something goes wrong. Go 1.27 adds a **goroutineleak** profile that uses the garbage collector to find goroutines that can never wake up.",
  ),
  analogy: md(
    "A goroutine dump is a photo of every worker on the factory floor, showing what each one is waiting for. pprof is a time-lapse of where the effort went. The flight recorder is an aircraft's black box: it continuously overwrites the last few seconds, and you pull it out after the incident.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'deadlock' } },
    caption: md(
      "In this conceptual simulation, every goroutine ends up blocked and the runtime reports `all goroutines are asleep - deadlock!`. A production service almost never gets that message: its HTTP listener goroutine is always alive, so a stuck group of goroutines is just **silently stuck**. That is why you need goroutine dumps and the leak profile to see it.",
    ),
  },
  internals: md(
    "### Goroutine dumps",
    "Sending `SIGQUIT` (`kill -QUIT <pid>`, or Ctrl-\\ in a terminal) makes a Go program print every goroutine's stack to stderr and exit with status 2. To get the same text **without** killing the process, fetch `/debug/pprof/goroutine?debug=2`. Each goroutine has a header with its id, its **wait reason** and, if it has been blocked for a minute or more, how long:",
    fence(`goroutine 19 [chan receive]:
main.worker(...)
	/app/main.go:13
created by main.main in goroutine 1
	/app/main.go:19 +0x76

goroutine 20 [sync.Mutex.Lock]:
internal/sync.runtime_SemacquireMutex(0x0?, 0x0?, 0x0?)
	/usr/local/go/src/runtime/sema.go:95 +0x25
internal/sync.(*Mutex).lockSlow(0x6103e0)
	/usr/local/go/src/internal/sync/mutex.go:149 +0x15a
sync.(*Mutex).Lock(...)
	/usr/local/go/src/sync/mutex.go:46
main.main.func1()
	/app/main.go:21 +0x34
created by main.main in goroutine 1
	/app/main.go:21 +0xa9`, 'text'),
    "Recorded with Go 1.27.5 from `pprof.Lookup(\"goroutine\").WriteTo(os.Stdout, 2)`; file paths shortened. Read it bottom-up: `created by` tells you who started the goroutine, the top frame in your own code tells you where it waits. Thousands of goroutines in the same state at the same line is the classic signature of a leak or a contended lock.",
    "### net/http/pprof",
    "Importing `net/http/pprof` for its side effect registers handlers under `/debug/pprof/` on `http.DefaultServeMux`. Never expose them on your public listener: they reveal internals and a 30-second CPU profile costs real CPU. Serve them on a separate, internal-only port:",
    fence(`import (
	"net/http"
	"net/http/pprof"
)

func startDebugServer() {
	mux := http.NewServeMux()
	mux.HandleFunc("/debug/pprof/", pprof.Index) // serves named profiles: heap, goroutine, goroutineleak, ...
	mux.HandleFunc("/debug/pprof/profile", pprof.Profile)
	mux.HandleFunc("/debug/pprof/trace", pprof.Trace)
	mux.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
	mux.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
	go http.ListenAndServe("localhost:6060", mux) // reach it via kubectl port-forward or SSH
}`),
    "- **Where is CPU going?** `go tool pprof http://localhost:6060/debug/pprof/profile?seconds=30`\n- **What holds memory?** `/debug/pprof/heap` (use `-sample_index=inuse_space`; `alloc_space` for allocation churn)\n- **What is every goroutine doing?** `/debug/pprof/goroutine?debug=2`\n- **Which goroutines can never wake up?** `/debug/pprof/goroutineleak` (Go 1.27)\n- **Who waits on locks and channels?** `/debug/pprof/block` and `/debug/pprof/mutex` (enable first with `runtime.SetBlockProfileRate` and `runtime.SetMutexProfileFraction`)\n- **What happened in the last 5 seconds, goroutine by goroutine?** `/debug/pprof/trace?seconds=5`, then `go tool trace`",
    "### The goroutineleak profile (Go 1.27)",
    "Experimental in Go 1.26 and generally available in 1.27. A goroutine blocked on a channel, mutex or `sync.Cond` is **leaked** if that primitive is unreachable from every runnable goroutine: nobody can ever unblock it. The runtime detects this during a special garbage-collection cycle, which `pprof` runs before writing the profile. It has false negatives: a primitive reachable through a global variable, or from the locals of a running goroutine, is not reported. The reverse holds, though: a goroutine it reports can never be unblocked, so a non-empty profile points at a real bug.",
  ),
  deepDive: md(
    "### Flight recorder (runtime/trace, Go 1.25+)",
    "A full execution trace shows every goroutine transition, but you cannot leave `trace.Start` running forever. The flight recorder keeps only a moving window in memory and writes it out on demand, for example when a request takes too long:",
    fence(`fr := trace.NewFlightRecorder(trace.FlightRecorderConfig{
	MinAge:   10 * time.Second, // keep at least the last ~10s
	MaxBytes: 16 << 20,         // but cap the window at ~16 MiB
})
if err := fr.Start(); err != nil {
	log.Fatal(err)
}

// later, in middleware, when a request is slow:
if elapsed > 2*time.Second && snapshotOnce.CompareAndSwap(false, true) {
	f, _ := os.Create("/tmp/slow-request.trace")
	fr.WriteTo(f) // the last seconds before the slow request finished
	f.Close()
}`),
    "Open the file with `go tool trace`. Only one flight recorder can be active at a time. Snapshot rarely (once, or rate-limited): writing a trace is not free.",
    "### Labels make profiles readable",
    "`pprof.Do(ctx, pprof.Labels(\"route\", \"/checkout\"), func(ctx context.Context) {...})` attaches labels to the goroutine and every goroutine it starts. CPU and goroutine profiles then let you filter with `-tagfocus=route=/checkout`.",
    "### Order of operations during an incident",
    "Capture first, then mitigate: grab `goroutine?debug=2`, a heap profile and, if CPU is hot, a 10–30 s CPU profile from **one** bad instance, then restart or roll back. The capture takes a minute and is the only evidence you will have.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"errors"
	"fmt"
	"runtime/pprof"
	"strings"
	"time"
)

// fetch starts a worker and waits for it, unless the caller's deadline
// has already passed. The bug: on the timeout path nobody ever receives
// from ch, so the worker blocks on its send forever.
func fetch(expired bool) (string, error) {
	ch := make(chan string) // unbuffered
	go func() {
		ch <- "data"
	}()
	if expired {
		return "", errors.New("deadline exceeded")
	}
	return <-ch, nil
}

func main() {
	for i := range 5 {
		_, err := fetch(i%2 == 0) // requests 0, 2 and 4 time out
		if err != nil {
			fmt.Printf("request %d: %v\\n", i, err)
		}
	}
	time.Sleep(100 * time.Millisecond) // give the workers time to block on their send

	var buf bytes.Buffer
	pprof.Lookup("goroutineleak").WriteTo(&buf, 1)
	for line := range strings.Lines(buf.String()) {
		if strings.HasPrefix(line, "goroutineleak profile") {
			fmt.Print(line)
		}
		if i := strings.Index(line, "main.fetch.func1"); i >= 0 {
			fn, _, _ := strings.Cut(line[i:], "+")
			fmt.Println("leaked at:", fn)
		}
	}
	fmt.Println("goroutines:", pprof.Lookup("goroutine").Count())
}`,
    expectedOutput: `request 0: deadline exceeded
request 2: deadline exceeded
request 4: deadline exceeded
goroutineleak profile: total 3
leaked at: main.fetch.func1
goroutines: 4`,
  },
  walkthrough: [
    { lines: [15, 24], text: "`fetch` starts a worker that sends on an **unbuffered** channel. On the happy path the caller receives. On the timeout path the caller returns early, nobody ever receives, and the worker blocks on `ch <- \"data\"` forever. Every timed-out request leaks one goroutine and whatever it references." },
    { lines: [27, 32], text: "Requests 0, 2 and 4 take the timeout path, so three workers leak. In production this is a slow climb in the goroutine count that tracks your timeout rate." },
    { lines: [33, 33], text: "The sleep only makes the demo reliable: the workers must actually reach their send before the profile is taken. A running goroutine is not leaked." },
    { lines: [35, 36], text: "Writing the `goroutineleak` profile first runs a leak-detecting GC cycle. Each `ch` is reachable only from its blocked worker, so all three are reported. Over HTTP this is `/debug/pprof/goroutineleak`." },
    { lines: [37, 45], text: "The profile groups identical stacks: one entry, count 3, at `main.fetch.func1`, the anonymous function on line 17. (The program strips the `+0x1d` PC offset to keep the output stable.)" },
    { lines: [46, 46], text: "The ordinary goroutine profile counts main plus the three leaked workers. Fix: `make(chan string, 1)` so the send always completes, or select on `ctx.Done()` in the worker." },
  ],
  mistakes: [
    {
      title: 'Exposing pprof on the public listener',
      wrong: `import _ "net/http/pprof"

func main() {
	http.HandleFunc("/orders", ordersHandler)
	http.ListenAndServe(":8080", nil) // DefaultServeMux now includes /debug/pprof/
}`,
      right: `func main() {
	public := http.NewServeMux()
	public.HandleFunc("/orders", ordersHandler)
	startDebugServer() // pprof on localhost:6060 with its own mux
	http.ListenAndServe(":8080", public)
}`,
      explanation: "The blank import registers its handlers on `http.DefaultServeMux`. If your public server also uses the default mux (`nil` handler), anyone on the internet can download heap profiles (which may contain data from memory) and trigger CPU-expensive profiles. Use a dedicated mux for public traffic and keep pprof on an internal port.",
    },
    {
      title: 'Restarting before capturing evidence',
      explanation: "A restart makes the symptom go away and destroys the goroutine stacks, the heap and the trace window that would have explained it. Take one minute to capture `goroutine?debug=2`, `heap` and a short CPU profile from an affected instance (or keep one bad instance out of the load balancer for analysis) before you restart the rest.",
    },
    {
      title: 'Expecting the runtime to report a stuck service as a deadlock',
      wrong: `// "If goroutines were stuck, Go would panic with
// 'all goroutines are asleep - deadlock!'"`,
      right: `// The deadlock detector only fires when *every* goroutine is blocked.
// A server's accept loop is in netpoll, so it never fires.
// Look at goroutine dumps, the goroutine count metric and goroutineleak.`,
      explanation: "The fatal deadlock error requires that no goroutine can make progress. In a network service the listener is waiting on the network poller, which counts as able to make progress, so a half-stuck service runs forever. Alert on `go_goroutines` growth and inspect the dump.",
    },
  ],
  bestPractices: [
    "Run a separate internal-only debug server with pprof; reach it with port-forwarding, never via the public listener.",
    "Graph the goroutine count and alert on sustained growth; it is the cheapest leak detector there is.",
    "When an instance misbehaves, capture goroutine, heap and CPU profiles before restarting it.",
    "Check `/debug/pprof/goroutineleak` (Go 1.27) whenever the goroutine count climbs; a reported leak is a real bug.",
    "Keep a flight recorder running in latency-sensitive services and snapshot it, rate-limited, when a request blows its budget.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A dump shows 4,800 goroutines with the header `[sync.Mutex.Lock, 6 minutes]` all at the same line in your cache package. What is the most likely problem?',
      options: [
        'The garbage collector is running too often',
        'One goroutine holds the cache mutex for a long time (or never unlocks it), and everyone else queues behind it',
        'GOMAXPROCS is set too low',
        'The goroutines are idle workers waiting for jobs, which is normal',
      ],
      answer: 1,
      explanation: "Thousands of goroutines waiting minutes for the same lock means the holder is slow or stuck, or forgot to unlock on some path. Find the goroutine that is *inside* the critical section (often in I/O while holding the lock). Idle workers would show `chan receive`, not `sync.Mutex.Lock`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which goroutine would the Go 1.27 `goroutineleak` profile report?',
      options: [
        'A goroutine blocked receiving on a channel stored in a package-level variable that nothing will ever send on',
        'A goroutine blocked sending on a channel that only it still references',
        'A goroutine in a tight CPU loop that never returns',
        'A goroutine waiting in `time.Sleep(time.Hour)`',
      ],
      answer: 1,
      explanation: "Detection is based on reachability: if the channel is reachable only from goroutines blocked on it, nobody can ever unblock them. A channel in a global variable is reachable, so that leak is a known false negative. Running and sleeping goroutines are not blocked on a concurrency primitive.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler leaks a goroutine on every request that times out. Which line should change?',
      code: `func handler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), time.Second)
	defer cancel()
	res := make(chan string)
	go func() {
		res <- slowLookup()
	}()
	select {
	case v := <-res:
		fmt.Fprintln(w, v)
	case <-ctx.Done():
		http.Error(w, "timeout", http.StatusGatewayTimeout)
	}
}`,
      bugLines: [4],
      explanation: "After a timeout nobody receives from `res`, so the goroutine blocks forever on its send. `make(chan string, 1)` lets the send complete and the goroutine exit. Better still, pass `ctx` into `slowLookup` so the work itself stops.",
    },
    {
      kind: 'mcq',
      prompt: 'You want to see exactly what every goroutine was doing in the two seconds **before** a rare 5-second request. Which tool fits best?',
      options: [
        'A 30-second CPU profile started after you get paged',
        'The runtime/trace flight recorder, snapshotted by middleware when a request exceeds its budget',
        'A heap profile',
        'Sending SIGQUIT to the process',
      ],
      answer: 1,
      explanation: "The flight recorder continuously keeps the recent trace window, so the snapshot contains the lead-up to the slow request. A profile started later misses it, a heap profile shows memory, and SIGQUIT kills the process and shows only the present.",
    },
  ],
  exercises: [
    {
      id: 'l7-debugging-live-ex1',
      title: 'Summarize a goroutine dump',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Large dumps have tens of thousands of lines; the first thing you want is a count per state. Implement `StateCounts(dump string) map[string]int`.",
        "A goroutine header looks like `goroutine 19 [chan receive, 12 minutes]:`. Count the state, which is the text inside the brackets **before the first comma** (`chan receive`). Ignore every other line, including `created by main.main in goroutine 1`.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// StateCounts counts goroutines per state in a goroutine dump
// (the format of SIGQUIT output and /debug/pprof/goroutine?debug=2).
func StateCounts(dump string) map[string]int {
	counts := map[string]int{}
	for line := range strings.Lines(dump) {
		// TODO: for header lines like "goroutine 19 [chan receive, 12 minutes]:",
		// count the state before the first comma ("chan receive").
		_ = line
	}
	return counts
}

func main() {
	dump := \`goroutine 1 [running]:
main.main()
	/app/main.go:23 +0xdd

goroutine 19 [chan receive, 12 minutes]:
main.worker(...)
	/app/main.go:13
created by main.main in goroutine 1
	/app/main.go:19 +0x76

goroutine 20 [sync.Mutex.Lock]:
main.main.func1()
	/app/main.go:21 +0x34

goroutine 21 [chan receive]:
main.worker(...)
	/app/main.go:13
\`
	c := StateCounts(dump)
	fmt.Println(c["running"], c["chan receive"], c["sync.Mutex.Lock"])
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// StateCounts counts goroutines per state in a goroutine dump
// (the format of SIGQUIT output and /debug/pprof/goroutine?debug=2).
func StateCounts(dump string) map[string]int {
	counts := map[string]int{}
	for line := range strings.Lines(dump) {
		rest, ok := strings.CutPrefix(line, "goroutine ")
		if !ok {
			continue
		}
		_, after, ok := strings.Cut(rest, " [")
		if !ok {
			continue
		}
		inside, _, ok := strings.Cut(after, "]")
		if !ok {
			continue
		}
		state, _, _ := strings.Cut(inside, ",")
		counts[state]++
	}
	return counts
}

func main() {
	dump := \`goroutine 1 [running]:
main.main()
	/app/main.go:23 +0xdd

goroutine 19 [chan receive, 12 minutes]:
main.worker(...)
	/app/main.go:13
created by main.main in goroutine 1
	/app/main.go:19 +0x76

goroutine 20 [sync.Mutex.Lock]:
main.main.func1()
	/app/main.go:21 +0x34

goroutine 21 [chan receive]:
main.worker(...)
	/app/main.go:13
\`
	c := StateCounts(dump)
	fmt.Println(c["running"], c["chan receive"], c["sync.Mutex.Lock"])
}`,
      hints: [
        "Use `strings.CutPrefix(line, \"goroutine \")`; lines that don't start with it are not headers.",
        "Then `strings.Cut(rest, \" [\")` and `strings.Cut(after, \"]\")` give you the bracket contents.",
        "Finally cut at the first `,` to drop extras like `12 minutes` or `locked to thread`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"maps"
	"testing"
)

const dump = \`goroutine 1 [running]:
main.main()
	/app/main.go:23 +0xdd

goroutine 19 [chan receive, 12 minutes]:
main.worker(...)
	/app/main.go:13
created by main.main in goroutine 1
	/app/main.go:19 +0x76

goroutine 20 [sync.Mutex.Lock]:
internal/sync.runtime_SemacquireMutex(0x0?, 0x0?, 0x0?)
	/usr/local/go/src/runtime/sema.go:95 +0x25
main.main.func1()
	/app/main.go:21 +0x34
created by main.main in goroutine 1
	/app/main.go:21 +0xa9

goroutine 21 [chan receive]:
main.worker(...)
	/app/main.go:13
created by main.main in goroutine 1
	/app/main.go:19 +0x76

goroutine 35 [select, 3 minutes, locked to thread]:
main.poll()
	/app/main.go:40 +0x50

goroutine 36 [IO wait]:
internal/poll.runtime_pollWait(0x7f, 0x72)
	/usr/local/go/src/runtime/netpoll.go:351 +0x85
\`

func TestStateCounts(t *testing.T) {
	got := StateCounts(dump)
	want := map[string]int{
		"running":         1,
		"chan receive":    2,
		"sync.Mutex.Lock": 1,
		"select":          1,
		"IO wait":         1,
	}
	if !maps.Equal(got, want) {
		t.Fatalf("StateCounts = %v, want %v", got, want)
	}
	if n := len(StateCounts("")); n != 0 {
		t.Fatalf("empty dump: got %d states, want 0", n)
	}
	if n := len(StateCounts("created by main.main in goroutine 1\\n")); n != 0 {
		t.Fatalf("a 'created by ... in goroutine N' line is not a header; got %d states", n)
	}
}` },
      expectedOutputDescription: '`TestStateCounts` passes; the program prints `1 2 1`.',
    },
  ],
  summary: [
    'Goroutine dumps (SIGQUIT, or goroutine?debug=2 without killing) show every goroutine\'s wait reason and stack.',
    'Serve net/http/pprof on an internal port with its own mux; never on the public listener.',
    'Go 1.27\'s goroutineleak profile finds goroutines blocked on primitives nothing can reach; it can miss leaks via globals.',
    'The runtime/trace flight recorder (Go 1.25+) keeps the last seconds of trace in memory for on-demand snapshots.',
    'Capture evidence from a bad instance before restarting it.',
  ],
  furtherReading: [
    { title: 'net/http/pprof package', url: 'https://pkg.go.dev/net/http/pprof', kind: 'package' },
    { title: 'Diagnostics (official guide)', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
    { title: 'Flight Recorder in Go 1.25', url: 'https://go.dev/blog/flight-recorder', kind: 'blog' },
    { title: 'runtime/trace: FlightRecorder', url: 'https://pkg.go.dev/runtime/trace#FlightRecorder', kind: 'package' },
    { title: 'Profiling Go Programs', url: 'https://go.dev/blog/pprof', kind: 'blog' },
  ],
  thinking: {
    model:
      'A misbehaving process is a crime scene: the evidence (stuck goroutines, a growing heap, the last seconds of scheduling) exists only while it runs. Collect first, restart second, and pick the tool by the question: what is everyone waiting on (goroutine dump), where does time go (CPU profile), where does memory go (heap profile), what just happened (flight recorder).',
    questions: [
      'Can I take this instance out of rotation and keep it alive while I collect evidence?',
      'Is the symptom stuck (goroutines), slow (CPU, block, mutex), growing (heap, goroutine count) or intermittent (execution trace)?',
      'What are most goroutines waiting on, and for how long?',
      'Is pprof reachable only on an internal port?',
      'What should be captured automatically next time, before anyone notices?',
    ],
    approach: [
      'Remove the bad instance from load balancing without killing it.',
      'Grab a goroutine dump (`debug=2`), a heap profile and a 30-second CPU profile.',
      'Group goroutines by stack and wait reason, and look for the biggest pile and how long it has waited.',
      'Compare with a healthy instance or an earlier profile (`pprof -base`).',
      'Then restart or roll back, and add a trigger that snapshots the flight recorder next time.',
    ],
    rulesOfThumb: [
      'Thousands of goroutines with the same stack, waiting for minutes, means a leak or a stuck dependency.',
      'A heap profile shows what is live now; compare two snapshots taken over time to find growth.',
      'Never expose pprof on the public listener; it leaks internals and lets anyone make the process do expensive work.',
    ],
    misconceptions: [
      {
        myth: 'If the service were deadlocked, Go would crash with "all goroutines are asleep".',
        reality: 'That fires only when no goroutine can run at all. A server always has an accept loop and timers, so a partial deadlock just hangs silently.',
      },
      {
        myth: 'Profiling in production is too risky.',
        reality: 'pprof\'s sampling profilers are designed for production use with low overhead; the risk is exposing the endpoint, not using it.',
      },
    ],
    models: ['measure-before-optimizing', 'find-the-bottleneck'],
  },
}
