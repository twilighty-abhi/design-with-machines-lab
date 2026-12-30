import type { Lesson } from '../../../types/content.ts'
import { go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-tracing-reading',
  moduleId: 'l7-m12-distributed-tracing',
  title: 'Reading traces to find latency',
  minutes: 12,
  glossary: ['sd-trace', 'sd-critical-path', 'sd-latency', 'sd-opentelemetry'],
  objectives: [
    'Read a trace waterfall: nesting, gaps, parallel and sequential children',
    'Compute self time and identify the critical path of a request',
    'Recognise common latency patterns: N+1 calls, serial fan-out, pool waits',
    'Compare head and tail sampling and their cost and visibility trade-offs',
  ],
  skills: ['production', 'performance', 'distributed'],
  intro: md(
    "A trace waterfall shows every span of one request on a shared timeline, children indented under parents. Reading it well is a skill: the longest bar is rarely the whole story. What matters is the **critical path**, the chain of spans the request actually waited on, and each span's **self time**, the part of its duration not explained by its children.",
    "Traces also cost money: every span is data to send, store and index. Production systems **sample**, keeping a fraction of traces. Which fraction, and whether you decide at the start of a request or after seeing how it went, determines whether the slow and failed requests you care about are still there when you look.",
  ),
  analogy: md(
    "A project plan (Gantt chart). Tasks that run in parallel don't add up; the project takes as long as its longest chain of dependent tasks. Speeding up a task that isn't on that chain doesn't move the delivery date. A task whose bar is long but whose subtasks fill it is just waiting; one with lots of empty space is doing work itself or waiting on something nobody recorded.",
  ),
  visual: {
    spec: { kind: 'trace-waterfall', props: { preset: 'fan-out' } },
    caption: md(
      "A handler that calls three backends in parallel (80, 250 and 120 ms) and waits for all of them. The **critical path** (◆) runs only through the 250 ms call and the database query beneath it: the other calls finish earlier, so speeding them up would not shorten the request. The query has the largest **self time**, so it is where to look first. The failed ads call is marked as an error even though the page used a fallback. Illustrative timings; switch to **N+1 queries** to see the other classic shape.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'http', props: { routes: ['GET /checkout'], middleware: ['tracing', 'auth'], withDB: true } },
      caption: md(
        "Follow one request through middleware, handler and database. Each stage is a span in the trace: the tracing middleware's server span is the root here, and the DB query is a child of the handler's span. Time not covered by any child shows up as self time. Conceptual model.",
      ),
    },
  ],
  internals: md(
    "### Reading a waterfall",
    list(
      "**Sequential children** (each starts where the previous ends) add up. If they don't depend on each other, running them concurrently is the cheapest win.",
      "**Parallel children** overlap; the parent waits for the slowest. Only that child is on the critical path.",
      "**Gaps** between children are self time: CPU work, lock waits, GC, or uninstrumented calls. Large unexplained gaps mean you need more spans or a profile.",
      "**Many identical short children** (`SELECT ... WHERE id = ?` × 50) is the N+1 pattern: batch them.",
      "**A long client span with a short server span** below it means time went to the network, a queue, or connection-pool waiting on the client side.",
    ),
    "### Self time and critical path",
    "Self time = duration minus the union of children's intervals (children can overlap, so don't just subtract their sum). The critical path starts at the root and repeatedly follows the child that finished last, the one its parent was waiting for. Optimising anything off that path doesn't reduce request latency.",
    "### Sampling",
    list(
      "**Head sampling** decides when the root span starts, usually with a ratio based on the trace ID, and records the decision in the `sampled` flag of `traceparent`. Downstream services follow the parent's decision (a *parent-based* sampler), so traces are complete. Cheap, but it decides before knowing whether the request will be slow or fail: at 1% you keep only 1% of your errors.",
      "**Tail sampling** buffers all spans of a trace (for example in the OpenTelemetry Collector) and decides once the trace is complete: keep all errors, all requests over 1 s, and 1% of the rest. Much better visibility; costs memory and a stateful collector tier that must see all spans of a trace.",
      "Because ratio samplers are a deterministic function of the trace ID, every service that uses the same ratio makes the same decision for a given trace even without propagation.",
    ),
    "### Traces versus metrics",
    "Traces explain individual requests; metrics show distributions cheaply. Use latency histograms to notice that p99 rose, then exemplars or a trace search (`duration > 1s`) to find representative slow traces and read them.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"fmt"
	"strings"
)

type Span struct {
	ID, Parent string
	Name       string
	Start, End int // ms since the trace started
}

var spans = []Span{
	{"1", "", "GET /checkout", 0, 120},
	{"2", "1", "auth.Verify", 2, 12},
	{"3", "1", "cart.Get", 12, 40},
	{"4", "3", "SELECT cart_items", 15, 35},
	{"5", "1", "pricing.Quote", 40, 70},
	{"6", "1", "inventory.Check", 40, 110},
	{"7", "1", "recs.Suggest", 40, 60},
	{"8", "1", "render", 110, 118},
}

func children(id string) []Span {
	var out []Span
	for _, s := range spans {
		if s.Parent == id {
			out = append(out, s)
		}
	}
	return out
}

// selfTime is the span's duration not covered by any child (children may overlap).
func selfTime(s Span) int {
	covered := make([]bool, s.End-s.Start)
	for _, c := range children(s.ID) {
		for t := max(c.Start, s.Start); t < min(c.End, s.End); t++ {
			covered[t-s.Start] = true
		}
	}
	self := 0
	for _, c := range covered {
		if !c {
			self++
		}
	}
	return self
}

func waterfall(s Span, depth int) {
	bar := strings.Repeat(" ", s.Start/5) + strings.Repeat("#", max(1, (s.End-s.Start)/5))
	fmt.Printf("%-22s %4dms self=%3dms |%s\n", strings.Repeat("  ", depth)+s.Name, s.End-s.Start, selfTime(s), bar)
	for _, c := range children(s.ID) {
		waterfall(c, depth+1)
	}
}

func main() {
	waterfall(spans[0], 0)
}`,
    expectedOutput: `GET /checkout           120ms self=  4ms |########################
  auth.Verify            10ms self= 10ms |##
  cart.Get               28ms self=  8ms |  #####
    SELECT cart_items    20ms self= 20ms |   ####
  pricing.Quote          30ms self= 30ms |        ######
  inventory.Check        70ms self= 70ms |        ##############
  recs.Suggest           20ms self= 20ms |        ####
  render                  8ms self=  8ms |                      #`,
  },
  walkthrough: [
    { lines: [8, 23], text: "A recorded trace as a flat list of spans with parent links, the same shape a tracing backend stores. Times are relative to the trace start." },
    { lines: [25, 33], text: "Rebuilding the tree: a span's children are the spans whose `Parent` is its ID." },
    { lines: [36, 50], text: "Self time marks every millisecond covered by at least one child and counts the rest. Pricing, inventory and recs overlap, so their union (40–110 ms) counts once." },
    { lines: [52, 58], text: "Draw each span as a bar at its start offset (1 `#` ≈ 5 ms), indenting children." },
    { lines: [60, 62], text: "Reading the output: the root has only 4 ms of self time, so the latency is in its children. Auth and cart run **sequentially** (2–12, 12–40): could they overlap? The three calls at 40 ms run in **parallel**, and the request waits 70 ms for `inventory.Check`, the critical path. Making pricing faster would change nothing." },
  ],
  mistakes: [
    {
      title: 'Optimising the biggest span that is not on the critical path',
      explanation: "In the example, `pricing.Quote` (30 ms) runs in parallel with `inventory.Check` (70 ms). Halving pricing saves 0 ms end to end. Find the critical path first, then optimise what's on it.",
    },
    {
      title: 'Subtracting the sum of children to get self time',
      explanation: "For the root above, children sum to 10 + 28 + 30 + 70 + 20 + 8 = 166 ms, more than the root's 120 ms, giving a negative \"self time\". Parallel children overlap; use the union of intervals.",
    },
    {
      title: 'Head sampling at 1% and expecting to debug every error',
      wrong: go`sdktrace.WithSampler(sdktrace.TraceIDRatioBased(0.01))`,
      right: go`// keep head sampling for volume, and add tail sampling in the Collector:
// keep every trace with an error or duration > 1s, plus a small share of the rest`,
      explanation: "A head sampler decides before the outcome is known. 99% of failing requests are dropped with everything else. Tail sampling, or recording errors as metrics and logs too, closes the gap.",
    },
  ],
  bestPractices: [
    "Find the critical path before optimising anything.",
    "Look for sequential independent calls that could run concurrently, and N+1 patterns.",
    "Instrument enough that large gaps (unexplained self time) are rare; use profiles for CPU-bound gaps.",
    "Use parent-based samplers so traces are complete across services.",
    "Use tail sampling (or always-keep rules) for errors and slow requests.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A 300 ms request has three children that start together and take 80, 250 and 120 ms. Which change reduces the request\'s latency most?',
      options: [
        'Making the 80 ms child 50 ms faster',
        'Making the 250 ms child 50 ms faster',
        'Making the 120 ms child 50 ms faster',
        'All three have the same effect',
      ],
      answer: 1,
      explanation: "The children are parallel, so the parent waits for the slowest. Only the 250 ms child is on the critical path.",
    },
    {
      kind: 'mcq',
      prompt: 'A trace shows 40 consecutive 3 ms `SELECT * FROM items WHERE id = $1` spans under one handler. What is the likely fix?',
      options: [
        'Add an index',
        'Run them all in parallel goroutines',
        'Batch them into one query (`WHERE id = ANY($1)`)',
        'Increase the connection pool size',
      ],
      answer: 2,
      explanation: "This is the N+1 pattern: per-row queries in a loop. Each is fast; the round trips add up. One batched query removes 39 round trips.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the main advantage of tail sampling over head sampling?',
      options: [
        'It needs no collector',
        'It can keep traces based on their outcome, such as errors or high latency',
        'It produces fewer spans in the application',
        'It works without trace context propagation',
      ],
      answer: 1,
      explanation: "The decision is made after the trace completes, so interesting traces can always be kept. The cost is buffering spans in a collector tier.",
    },
  ],
  exercises: [
    {
      id: 'l7-tracing-reading-ex1',
      title: 'Find the critical path',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `CriticalPath(spans)`. Start at the root (the span with `Parent == \"\"`), then repeatedly move to the child with the **latest `End`**: the one the parent was waiting for. On a tie, keep the child that appears first in `spans`. Return the names along the path, root first. Spans may be listed in any order; return an empty result for no spans.",
      ),
      starter: go`package main

import "fmt"

type Span struct {
	ID, Parent string
	Name       string
	Start, End int // ms
}

// CriticalPath starts at the root span (Parent == "") and repeatedly steps
// to the child that ends last: the one its parent waited for. Ties go to the
// child that appears first in spans. It returns the names along the path.
func CriticalPath(spans []Span) []string {
	// TODO: find the root, then follow the latest-ending child until none is left.
	return nil
}

func main() {
	spans := []Span{
		{"1", "", "GET /checkout", 0, 120},
		{"3", "1", "cart.Get", 12, 40},
		{"6", "1", "inventory.Check", 40, 110},
		{"9", "6", "SELECT stock", 45, 105},
		{"5", "1", "pricing.Quote", 40, 70},
	}
	fmt.Println(CriticalPath(spans))
}`,
      solution: go`package main

import "fmt"

type Span struct {
	ID, Parent string
	Name       string
	Start, End int // ms
}

// CriticalPath starts at the root span (Parent == "") and repeatedly steps
// to the child that ends last: the one its parent waited for. Ties go to the
// child that appears first in spans. It returns the names along the path.
func CriticalPath(spans []Span) []string {
	var cur *Span
	for i := range spans {
		if spans[i].Parent == "" {
			cur = &spans[i]
			break
		}
	}
	var path []string
	for cur != nil {
		path = append(path, cur.Name)
		var next *Span
		for i := range spans {
			s := &spans[i]
			if s.Parent == cur.ID && (next == nil || s.End > next.End) {
				next = s
			}
		}
		cur = next
	}
	return path
}

func main() {
	spans := []Span{
		{"1", "", "GET /checkout", 0, 120},
		{"3", "1", "cart.Get", 12, 40},
		{"6", "1", "inventory.Check", 40, 110},
		{"9", "6", "SELECT stock", 45, 105},
		{"5", "1", "pricing.Quote", 40, 70},
	}
	fmt.Println(CriticalPath(spans))
}`,
      hints: [
        "Find the root with a loop, keeping a pointer `cur *Span` (index into the slice to avoid copying).",
        "For each step, scan all spans for those with `Parent == cur.ID` and keep the one with the largest `End`. Use `>` (not `>=`) so ties keep the first.",
        "Stop when no child exists: `cur = next` with `next == nil` ends the loop.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"slices"
	"testing"
)

func TestCriticalPath(t *testing.T) {
	spans := []Span{
		{"8", "1", "render", 110, 118},
		{"2", "1", "auth.Verify", 2, 12},
		{"1", "", "GET /checkout", 0, 120},
		{"6", "1", "inventory.Check", 40, 110},
		{"10", "6", "cache.Get", 41, 44},
		{"9", "6", "SELECT stock", 45, 105},
		{"5", "1", "pricing.Quote", 40, 70},
		{"11", "9", "pool.Acquire", 45, 95},
	}
	want := []string{"GET /checkout", "render"}
	if got := CriticalPath(spans); !slices.Equal(got, want) {
		t.Fatalf("CriticalPath = %q, want %q (render ends last under the root)", got, want)
	}

	spans = spans[1:] // drop render
	want = []string{"GET /checkout", "inventory.Check", "SELECT stock", "pool.Acquire"}
	if got := CriticalPath(spans); !slices.Equal(got, want) {
		t.Fatalf("CriticalPath = %q, want %q", got, want)
	}

	tie := []Span{
		{"r", "", "root", 0, 50},
		{"a", "r", "first", 0, 40},
		{"b", "r", "second", 10, 40},
	}
	if got := CriticalPath(tie); !slices.Equal(got, []string{"root", "first"}) {
		t.Fatalf("tie: got %q, want [root first]", got)
	}

	if got := CriticalPath([]Span{{"x", "", "only", 0, 5}}); !slices.Equal(got, []string{"only"}) {
		t.Fatalf("single span: got %q", got)
	}
	if got := CriticalPath(nil); len(got) != 0 {
		t.Fatalf("no spans: got %q, want empty", got)
	}
}` },
      expectedOutputDescription: '`TestCriticalPath` passes.',
    },
  ],
  summary: [
    'Read waterfalls for sequential vs parallel children, gaps and repeated short spans.',
    'Self time is duration minus the union of children; the critical path follows the latest-ending child.',
    'Only work on the critical path affects end-to-end latency.',
    'Head sampling is cheap but outcome-blind; tail sampling keeps errors and slow traces.',
    'Use metrics to notice regressions and traces to explain them.',
  ],
  furtherReading: [
    { title: 'OpenTelemetry: Sampling', url: 'https://opentelemetry.io/docs/concepts/sampling/', kind: 'official' },
    { title: 'OpenTelemetry: Traces', url: 'https://opentelemetry.io/docs/concepts/signals/traces/', kind: 'official' },
    { title: 'OpenTelemetry: Tracing SDK specification (samplers)', url: 'https://opentelemetry.io/docs/specs/otel/trace/sdk/', kind: 'spec' },
  ],
  thinking: {
    model:
      'A waterfall is a timeline of waiting. The question is never "which bar is longest?" but "which chain of bars did the request actually have to wait for?"; speeding up anything off that chain changes nothing the user feels.',
    questions: [
      'Which spans are on the critical path, the chain that ends last?',
      'Where are the gaps: time inside a parent that no child explains?',
      'Are children running one after another when they could run in parallel?',
      'Do I see a ladder of many short, identical spans (an N+1)?',
      'Is this trace typical or an outlier, and how was it chosen by sampling?',
    ],
    approach: [
      'Start at the root and walk down, at each level following the child that ends last.',
      'For each span on that path, compute self time: its duration minus the union of its children.',
      'Classify the big contributors: self time (CPU or uninstrumented waiting), serial calls, repeated calls, or gaps.',
      'Put a fast trace of the same endpoint next to it and look at what differs.',
      'Confirm the pattern holds across many traces, or in metrics, before changing code.',
    ],
    rulesOfThumb: [
      'A gap with no child usually means uninstrumented work or waiting for a pool, a lock or the scheduler.',
      'Many identical short spans in a row are almost always a loop that should be a batch.',
      'Make independent work run in parallel before making each piece faster.',
      'Head sampling shows typical requests; use tail sampling when you need the errors and the slow outliers.',
    ],
    misconceptions: [
      {
        myth: 'Self time is a span\'s duration minus the sum of its children.',
        reality: 'Parallel children overlap, so you subtract the union of their intervals; the sum can exceed the parent and give a negative answer.',
      },
      {
        myth: 'One slow trace shows where the system is slow.',
        reality: 'One trace is one sample. Check with metrics or many traces that the pattern is common before optimising for it.',
      },
    ],
    models: ['find-the-bottleneck', 'tails-not-averages', 'measure-before-optimizing'],
  },
}
