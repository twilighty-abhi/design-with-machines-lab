import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import (
	"bytes"
	"fmt"
	"io"
	"log"
	"runtime/trace"
	"sync"
	"time"
)

// SlowCapture keeps one flight-recorder snapshot of the first slow request.
type SlowCapture struct {
	fr        *trace.FlightRecorder
	threshold time.Duration
	once      sync.Once
	out       io.Writer
}

// Observe is called after each request with its duration. It reports
// whether this call wrote a snapshot to c.out.
func (c *SlowCapture) Observe(elapsed time.Duration) bool {
	// TODO: if elapsed exceeds the threshold, write the flight recorder's
	// window to c.out, but only for the first slow request.
	return false
}

func main() {
	fr := trace.NewFlightRecorder(trace.FlightRecorderConfig{MinAge: time.Second})
	if err := fr.Start(); err != nil {
		log.Fatal(err)
	}
	defer fr.Stop()
	var buf bytes.Buffer
	c := &SlowCapture{fr: fr, threshold: 50 * time.Millisecond, out: &buf}
	fmt.Println(c.Observe(10*time.Millisecond), c.Observe(90*time.Millisecond), buf.Len() > 0)
}`

const exSolution = `package main

import (
	"bytes"
	"fmt"
	"io"
	"log"
	"runtime/trace"
	"sync"
	"time"
)

// SlowCapture keeps one flight-recorder snapshot of the first slow request.
type SlowCapture struct {
	fr        *trace.FlightRecorder
	threshold time.Duration
	once      sync.Once
	out       io.Writer
}

// Observe is called after each request with its duration. It reports
// whether this call wrote a snapshot to c.out.
func (c *SlowCapture) Observe(elapsed time.Duration) bool {
	if elapsed <= c.threshold {
		return false
	}
	wrote := false
	c.once.Do(func() {
		if _, err := c.fr.WriteTo(c.out); err != nil {
			log.Print(err)
			return
		}
		wrote = true
	})
	return wrote
}

func main() {
	fr := trace.NewFlightRecorder(trace.FlightRecorderConfig{MinAge: time.Second})
	if err := fr.Start(); err != nil {
		log.Fatal(err)
	}
	defer fr.Stop()
	var buf bytes.Buffer
	c := &SlowCapture{fr: fr, threshold: 50 * time.Millisecond, out: &buf}
	fmt.Println(c.Observe(10*time.Millisecond), c.Observe(90*time.Millisecond), buf.Len() > 0)
}`

export const lesson: Lesson = {
  id: 'l6-trace-flight-recorder',
  moduleId: 'l6-m12-execution-tracing',
  title: 'Flight recording in production',
  minutes: 12,
  glossary: ['flight-recorder', 'execution-trace', 'sd-trace'],
  objectives: [
    'Explain why a ring buffer of recent trace data beats starting a trace after a problem',
    'Configure trace.FlightRecorder (Go 1.25+) with MinAge and MaxBytes',
    'Snapshot the window on a trigger such as a slow request, exactly once',
    'Know the limits: one recorder per process, overhead, and data sensitivity',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "The hardest latency bugs are rare: one request in ten thousand takes two seconds. By the time an alert fires and someone fetches `/debug/pprof/trace?seconds=5`, the moment has passed, and the new trace shows a healthy service. What you want is the trace of the **few seconds just before** the bad request finished.",
    "A **flight recorder** does exactly that. Tracing runs continuously, but the runtime keeps only a moving window of the most recent data in memory. When your code notices something wrong (a slow request, a timeout, an error spike), it calls `WriteTo` and gets a normal trace file covering the recent past. `trace.FlightRecorder` joined the standard library in **Go 1.25**, after living in `golang.org/x/exp/trace`.",
  ),
  analogy: md(
    "An aircraft's flight data recorder doesn't store every flight forever; it overwrites the oldest data and always holds the last stretch. Nobody reads it on a normal day. After an incident, investigators pull exactly the minutes that matter. A dashcam that keeps the last 30 seconds and saves them when it feels a jolt is the same idea.",
  ),
  internals: md(
    "### The API (runtime/trace, Go 1.25+)",
    fence(`fr := trace.NewFlightRecorder(trace.FlightRecorderConfig{
	MinAge:   10 * time.Second, // keep at least this much history
	MaxBytes: 16 << 20,         // but never more than ~16 MiB (takes precedence)
})
if err := fr.Start(); err != nil { ... }
defer fr.Stop()

// later, when something interesting happens:
var f *os.File = ...
fr.WriteTo(f) // snapshot of the current window, a regular trace file`),
    "- **MinAge** is a lower bound on how far back the window reaches. Set it to comfortably more than the problem you're chasing: for a 5-second timeout, about 10 seconds. Zero means an implementation-defined default on the order of seconds.\n- **MaxBytes** caps the window's size and wins over MinAge. Both are hints: the docs say neither the snapshot size nor the memory overhead is strictly guaranteed.\n- `WriteTo` returns an error if the recorder isn't running or another `WriteTo` is in progress; only one goroutine may snapshot at a time.\n- Only **one** flight recorder may be active per process (currently), though it can run at the same time as a regular `trace.Start` consumer.",
    "### How it works (gc runtime)",
    "Since the Go 1.22 tracer redesign, the runtime splits the trace into self-contained **generations** every so often. The flight recorder holds recent generations in memory and drops the oldest once they are older than MinAge (subject to MaxBytes). A snapshot is a sequence of whole generations, which is why it opens in `go tool trace` like any other trace. The cost is the cost of tracing itself, small for many applications (about 1–2% CPU per the Go blog), plus the memory for the window.",
    "### Choosing a trigger",
    "- Request latency above a threshold (the most common).\n- A deadline-exceeded or specific error.\n- A health check or watchdog noticing a stall.",
    "Snapshot **once** (or rate-limit, e.g. once per hour) so a burst of slow requests doesn't write a burst of large files, and so concurrent `WriteTo` calls don't fail. Write the snapshot somewhere durable (a file, an object store) and log where.",
  ),
  deepDive: md(
    "### Wiring it into an HTTP server",
    fence(`func withSlowCapture(next http.Handler, fr *trace.FlightRecorder) http.Handler {
	var once sync.Once
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		if time.Since(start) > 300*time.Millisecond {
			once.Do(func() {
				f, err := os.Create("/var/tmp/slow-request.trace")
				if err != nil {
					log.Print(err)
					return
				}
				defer f.Close()
				if _, err := fr.WriteTo(f); err != nil {
					log.Print(err)
				}
			})
		}
	})
}`),
    "Annotating requests with tasks (`trace.NewTask`) makes the slow one easy to find inside the snapshot: open **User-defined tasks** in `go tool trace` and sort by duration.",
    "### Sensitivity",
    "Traces contain stack traces, goroutine labels and any strings you pass to `trace.Log`. Treat snapshots like logs from production: don't log secrets or personal data into them, and store them with the same access controls.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"log"
	"runtime/trace"
	"sync"
	"time"
)

// slowThreshold is how long a request may take before we keep a snapshot.
const slowThreshold = 50 * time.Millisecond

var (
	fr       *trace.FlightRecorder
	snapOnce sync.Once
	snapshot bytes.Buffer
)

func handle(id int) {
	start := time.Now()
	if id == 3 {
		time.Sleep(80 * time.Millisecond) // the rare slow request
	}
	if time.Since(start) > slowThreshold {
		snapOnce.Do(func() {
			if _, err := fr.WriteTo(&snapshot); err != nil {
				log.Print(err)
				return
			}
			fmt.Println("captured snapshot for request", id)
		})
	}
}

func main() {
	fr = trace.NewFlightRecorder(trace.FlightRecorderConfig{
		MinAge:   time.Second,
		MaxBytes: 1 << 20,
	})
	if err := fr.Start(); err != nil {
		log.Fatal(err)
	}
	fmt.Println("recording:", fr.Enabled())

	for id := range 5 {
		handle(id)
	}
	fr.Stop()
	fmt.Println("recording:", fr.Enabled())
	fmt.Println("snapshot has data:", snapshot.Len() > 0)
}`,
    expectedOutput: `recording: true
captured snapshot for request 3
recording: false
snapshot has data: true`,
  },
  walkthrough: [
    { lines: [38, 44], text: "Create the recorder with a 1-second minimum window capped at 1 MiB, and start it. From now on the runtime traces continuously but keeps only the recent window." },
    { lines: [21, 25], text: "Requests are fast except request 3, which sleeps 80 ms to simulate the rare slow case." },
    { lines: [26, 34], text: "After a request, compare its duration with the threshold. The first slow request snapshots the window with `WriteTo`; `sync.Once` ensures it happens only once." },
    { lines: [47, 52], text: "Stop the recorder. In production the snapshot would go to a file and be opened with `go tool trace`; here the program only checks that the snapshot contains data, since its bytes differ on every run." },
  ],
  mistakes: [
    {
      title: 'Snapshotting on every slow request',
      wrong: `if elapsed > threshold {
	fr.WriteTo(f) // every time
}`,
      right: `if elapsed > threshold {
	once.Do(func() { fr.WriteTo(f) })
}`,
      explanation: "During an incident, many requests are slow at once. Unbounded snapshots write many megabytes per request, and concurrent `WriteTo` calls return an error anyway (only one may run at a time). Snapshot once, or rate-limit.",
    },
    {
      title: 'A window shorter than the problem',
      wrong: `trace.FlightRecorderConfig{MinAge: 500 * time.Millisecond}
// investigating requests that time out after 5 s`,
      right: `trace.FlightRecorderConfig{MinAge: 10 * time.Second, MaxBytes: 64 << 20}`,
      explanation: "If the window is shorter than the slow request, the snapshot starts in the middle of it and the cause may be gone. Size MinAge to about twice the duration you're debugging, and raise MaxBytes enough for that much data at your traffic level.",
    },
    {
      title: 'Starting a second flight recorder',
      wrong: `fr1 := trace.NewFlightRecorder(cfg)
fr1.Start()
fr2 := trace.NewFlightRecorder(cfg) // e.g. in a library
err := fr2.Start() // error`,
      explanation: "Currently only one flight recorder may be active per process, and `Start` on a second returns an error. Create it once in `main` and pass it to the code that triggers snapshots; libraries shouldn't start their own.",
    },
  ],
  bestPractices: [
    "Run a flight recorder continuously in services where rare latency spikes matter, after measuring its overhead.",
    "Size MinAge to about twice the latency you're investigating; cap memory with MaxBytes.",
    "Trigger on concrete symptoms (slow request, timeout) and snapshot once or rate-limited.",
    "Annotate requests with trace tasks so the slow one is easy to find in the snapshot.",
    "Store snapshots with production access controls; they can contain sensitive strings.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why is a flight recorder better than fetching `/debug/pprof/trace?seconds=5` when an alert fires?',
      options: [
        'It has lower overhead than any other trace',
        'It captures the recent past, so the snapshot includes the moments before the problem was noticed',
        'It doesn\'t need runtime/trace',
        'It records CPU profiles instead of traces',
      ],
      answer: 1,
      explanation: "A trace started after the alert records the future, when the problem may be gone. The flight recorder keeps a moving window, so a snapshot covers what already happened.",
    },
    {
      kind: 'mcq',
      prompt: 'You set `MinAge: 30*time.Second, MaxBytes: 1 << 20` on a busy service. What happens?',
      options: [
        'The window always covers 30 seconds, using as much memory as needed',
        'MaxBytes takes precedence, so the window may cover much less than 30 seconds',
        'Start returns an error because the settings conflict',
        'MinAge takes precedence and MaxBytes is ignored',
      ],
      answer: 1,
      explanation: "The docs state MaxBytes takes precedence over MinAge. With only 1 MiB on a busy service, the window may hold far less than 30 seconds.",
    },
    {
      kind: 'mcq',
      prompt: 'In which Go release did `trace.FlightRecorder` become part of the standard library?',
      options: ['Go 1.21', 'Go 1.22', 'Go 1.25', 'Go 1.27'],
      answer: 2,
      explanation: "It was an experiment in `golang.org/x/exp/trace` and was added to `runtime/trace` in Go 1.25. It builds on the tracer redesign that let traces be split into self-contained generations.",
    },
  ],
  exercises: [
    {
      id: 'l6-trace-flight-recorder-ex1',
      title: 'Capture the first slow request',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Complete `Observe`. When a request's `elapsed` time is **greater than** `c.threshold`, write the flight recorder's window to `c.out`, but only for the first slow request. Return `true` only from the call that actually wrote a snapshot.",
        "The test starts a real flight recorder and checks a fast request, a slow one, and a second slow one.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Return `false` immediately for fast requests.",
        "`c.fr.WriteTo(c.out)` writes the snapshot; check its error.",
        "Wrap the write in `c.once.Do(...)` and set a local `wrote` flag inside the closure, then return it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"runtime/trace"
	"testing"
	"time"
)

func TestObserve(t *testing.T) {
	fr := trace.NewFlightRecorder(trace.FlightRecorderConfig{MinAge: time.Second})
	if err := fr.Start(); err != nil {
		t.Fatal(err)
	}
	defer fr.Stop()
	var buf bytes.Buffer
	c := &SlowCapture{fr: fr, threshold: 50 * time.Millisecond, out: &buf}

	if c.Observe(10 * time.Millisecond) {
		t.Fatal("fast request must not snapshot")
	}
	if c.Observe(50 * time.Millisecond) {
		t.Fatal("a request exactly at the threshold is not slow")
	}
	if buf.Len() != 0 {
		t.Fatal("nothing should be written for fast requests")
	}
	if !c.Observe(90 * time.Millisecond) {
		t.Fatal("first slow request must snapshot and return true")
	}
	if buf.Len() == 0 {
		t.Fatal("snapshot is empty")
	}
	n := buf.Len()
	if c.Observe(120 * time.Millisecond) {
		t.Fatal("second slow request must not snapshot again")
	}
	if buf.Len() != n {
		t.Fatal("second slow request wrote more data")
	}
}`,
      },
      expectedOutputDescription: '`TestObserve` passes.',
    },
  ],
  summary: [
    'A flight recorder traces continuously but keeps only a recent window in memory.',
    'trace.FlightRecorder is in runtime/trace since Go 1.25; configure MinAge and MaxBytes (which wins).',
    'Call WriteTo on a trigger to get a normal trace file of the recent past.',
    'Snapshot once or rate-limited; one recorder per process; one WriteTo at a time.',
    'Snapshots may hold sensitive data; store them like production logs.',
  ],
  furtherReading: [
    { title: 'Go blog: Flight Recorder in Go 1.25', url: 'https://go.dev/blog/flight-recorder', kind: 'blog' },
    { title: 'Package runtime/trace (FlightRecorder)', url: 'https://pkg.go.dev/runtime/trace#FlightRecorder', kind: 'package' },
    { title: 'Go blog: More powerful Go execution traces', url: 'https://go.dev/blog/execution-traces-2024', kind: 'blog' },
    { title: 'Go 1.25 release notes', url: 'https://go.dev/doc/go1.25', kind: 'official' },
  ],
  thinking: {
    model: 'A flight recorder is a trace that is always running into a ring buffer and throws away its oldest data. When something goes wrong you save the last few seconds, so you capture the moment before the problem instead of starting to record after it.',
    questions: [
      'What event should trigger a snapshot: a slow request, an error spike, a stuck queue?',
      'How far back does the window need to reach to include the cause, not just the symptom?',
      'How many snapshots do I want, given that each costs time, disk and possibly sensitive data?',
      'Who else in this process might start a recorder or trace?',
    ],
    approach: [
      'Start one trace.FlightRecorder at process start with MinAge and MaxBytes sized to cover the problem\'s lead-up.',
      'Define a precise trigger, such as a request slower than a threshold, and detect it where the request completes.',
      'Snapshot exactly once per incident (sync.Once or a rate limit) and write it to storage you control.',
      'Open the snapshot in go tool trace and work backwards from the trigger moment.',
    ],
    rulesOfThumb: [
      'Make the window comfortably longer than the slowest event you want to explain.',
      'Rate-limit snapshots; the first one is the valuable one.',
      'Treat trace files like logs: they can contain names and data, so control access and retention.',
    ],
    misconceptions: [
      { myth: 'Starting a trace when an alert fires captures the cause.', reality: 'By then the cause has passed; only a recorder that was already running holds the seconds before the alert.' },
    ],
    models: ['what-if-it-fails', 'short-feedback-loops'],
  },
}
