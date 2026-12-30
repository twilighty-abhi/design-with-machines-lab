import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-async-stream-processing',
  moduleId: 'b5-m3-async-processing',
  title: 'Stream processing basics',
  minutes: 14,
  objectives: [
    'Distinguish event time from processing time and explain why results differ',
    'Describe tumbling, hopping (sliding) and session windows',
    'Explain watermarks, allowed lateness and what happens to late events',
    'Build an exactly-once-effect pipeline from at-least-once delivery with idempotent, deduplicating writes',
  ],
  skills: ['scalability', 'distributed', 'system-design'],
  intro: md(
    "A batch job answers a question about data that has stopped changing: *how many orders did we take yesterday?* A **stream processor** answers it continuously, over data that never stops arriving: *orders per minute, right now*, *users with more than five failed logins in the last ten minutes*, *revenue per region, updated every few seconds*.",
    "That sounds like a loop over a queue, and at its core it is. What makes it hard is **time**. Events are produced on phones, browsers and servers, travel over unreliable networks, sit in partitions and arrive late and out of order. A stream processor must decide which window an event belongs to, when a window is complete enough to publish, and what to do with an event that shows up after that. It also has to keep state (counts, sums, open sessions) safe across crashes without counting anything twice.",
  ),
  analogy: md(
    "Counting votes on election night. Ballots are stamped with the polling-station time (event time) but reach the counting centre in batches, some delayed by traffic (processing time). Officials announce a district's result once they are confident nearly all of its ballots are in (a watermark), keep accepting stragglers for a while (allowed lateness), and log any ballot that turns up after certification for review (a side output). A ballot accidentally delivered twice must not be counted twice (deduplication).",
  ),
  visual: {
    spec: { kind: 'stream-windows', props: { window: 'tumbling', size: 10, watermarkDelay: 4, allowedLateness: 0 } },
    caption: md(
      "Simulation (model). Events arrive one per step in processing-time order and are counted in 10-second tumbling windows by **event time**. The watermark trails the largest event time seen by 4 s; a window fires when the watermark passes its end. `e7` arrives out of order but before the watermark, so it still counts; `e11` and `e13` arrive after their windows fired and are dropped. Raise **Allowed lateness** to 10 s and they update their windows instead; raise the **watermark delay** and fewer events are late, but every result is emitted later. The last column shows how windowing by processing time would mis-count the same stream.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concept', props: { concept: 'message-queue' } },
      caption: md(
        "A stream processor is a consumer that never finishes. Slow the consumer down and watch the backlog grow: every event in that backlog will be processed later than it happened, which is exactly the gap between processing time and event time this lesson is about. Conceptual simulation; assumptions are listed in the panel.",
      ),
    },
  ],
  internals: md(
    "### Event time vs processing time",
    "- **Event time**: when the thing happened, a timestamp carried in the event.\n- **Processing time**: when the processor sees it.",
    "Counting by processing time is simple and always \"complete\", but results change whenever the pipeline slows down or a backlog is replayed, so the same input produces different answers. Counting by event time gives answers that describe reality and are reproducible, but you must decide how long to wait for stragglers ([Flink: Timely stream processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/)).",
    "### Windows",
    "- **Tumbling**: fixed size, non-overlapping: [0,60), [60,120). Each event is in exactly one window.\n- **Hopping / sliding**: fixed size with a smaller advance (a 10-minute window every minute). Each event lands in several windows.\n- **Session**: per key, a window that stays open while events keep coming and closes after a gap of inactivity. Size varies per user.",
    "### Watermarks and lateness",
    "A **watermark** is the processor's claim that *no more events with event time ≤ W are expected*. A simple heuristic watermark is *max event time seen minus a bound*. When the watermark passes a window's end, the window fires and its result is emitted. An event that arrives for a window that has already fired is **late**: drop it, send it to a side output for separate handling, or (with *allowed lateness*) keep window state a bit longer and emit an updated result. The tradeoff is direct: a larger bound means more complete results and higher latency ([The Dataflow Model, VLDB 2015](https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf)).",
    "### State and exactly-once effects",
    "Windows, joins and deduplication need **state**, which must survive crashes. Stream processors checkpoint state together with the input offsets, so after a restart they resume from a consistent point ([Flink: Stateful stream processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/stateful-stream-processing/)). Delivery underneath is still at-least-once: after a restart some events are processed again. *Exactly-once* in practice means **exactly-once effect**:",
    "1. state and offsets are restored together, so replayed events rebuild the same state; and\n2. outputs are **idempotent** (upsert keyed by window and key, or deduplicate by event id) or **transactional** (Kafka Streams can commit output records and consumer offsets in one Kafka transaction; see [Kafka Streams](https://kafka.apache.org/documentation/streams/)).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Click stream → windowed aggregation → idempotent sink',
        design: {
          nodes: [
            { id: 'apps', kind: 'client', label: 'Mobile and web apps', x: 80, y: 300 },
            { id: 'ingest', kind: 'go-service', label: 'ingest API (stamps nothing: event time comes from the client)', x: 270, y: 300, replicas: 3 },
            { id: 'kafka', kind: 'kafka', label: 'clicks topic (key = user id)', x: 480, y: 300, replicas: 3 },
            { id: 'proc', kind: 'worker', label: 'stream processor: 1-min tumbling windows, watermark = max - 30s', x: 700, y: 300, replicas: 4, config: { state: 'checkpointed with offsets', late: 'side output' } },
            { id: 'pg', kind: 'postgres', label: 'clicks_per_minute (upsert on window, page)', x: 900, y: 180 },
            { id: 'late', kind: 'object-storage', label: 'late events for batch correction', x: 900, y: 430 },
            { id: 'mon', kind: 'monitoring', label: 'lag, watermark delay, late count', x: 700, y: 520 },
          ],
          edges: [
            { id: 'a-i', from: 'apps', to: 'ingest', protocol: 'https' },
            { id: 'i-k', from: 'ingest', to: 'kafka', protocol: 'kafka', async: true },
            { id: 'k-p', from: 'kafka', to: 'proc', protocol: 'kafka', async: true },
            { id: 'p-pg', from: 'proc', to: 'pg', protocol: 'sql', label: 'idempotent upsert' },
            { id: 'p-late', from: 'proc', to: 'late', protocol: 's3', async: true },
            { id: 'p-mon', from: 'proc', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'click', name: 'A click', steps: [
                { edge: 'a-i', note: 'event carries its own timestamp' },
                { edge: 'i-k', note: 'partitioned by user: per-user order preserved' },
                { edge: 'k-p', note: 'added to the window for its event time' },
                { edge: 'p-pg', note: 'window fires when the watermark passes its end: upsert, so a replay writes the same row' },
                { edge: 'p-late', note: 'events for already-fired windows' },
                { edge: 'p-mon' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Events flow through a partitioned log into a processor that keeps per-window state, checkpointed together with offsets. Results are written with an upsert keyed by window and page, so replaying after a crash rewrites the same rows instead of adding to them. Late events are kept for a batch correction instead of disappearing silently.",
    ),
  },
  tradeoffs: md(
    "- **Processing-time windows**: lowest latency, simplest, no late data. Results depend on delays and replays; fine for operational monitoring (\"requests per second now\"), wrong for business facts (\"sales on Tuesday\").\n- **Event-time windows with a tight watermark**: fast results, more late events dropped or corrected later.\n- **Event-time windows with a loose watermark or allowed lateness**: more complete results; higher latency and more state held in memory.\n- **Emit early, then update** (speculative results refined as late data arrives): good for dashboards; consumers must handle updated results (upserts, not appends).\n- **Stream processor framework** (Flink, Kafka Streams and others): checkpointing, windows and exactly-once integration built in, at the cost of a framework to learn and operate. **Hand-written consumer**: simple for stateless transforms and small aggregations; state, rebalancing and recovery become yours.\n- **Streaming vs batch**: streaming gives fresh results; batch over the same data is simpler and naturally complete. Many systems use streaming for freshness and periodic batch to correct late data.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

// An event as it arrives at the stream processor. EventTime is when it
// happened (set by the producer); Arrival is when we see it.
type Event struct {
	User      string
	EventTime int // seconds
	Arrival   int // seconds
}

const window = 10 // tumbling windows [0,10), [10,20), ...

func windowStart(t int) int { return t - t%window }

// processingTime counts each event in the window of its arrival time and
// emits a window as soon as the clock passes its end.
func processingTime(events []Event) map[int]int {
	counts := map[int]int{}
	for _, e := range events {
		counts[windowStart(e.Arrival)]++
	}
	return counts
}

// eventTime counts by EventTime. A window [s, s+10) is emitted once the
// watermark (max event time seen - bound) passes s+10. Events
// for an already-emitted window are late and go to a side output.
func eventTime(events []Event, bound int) (emitted map[int]int, late []Event) {
	open := map[int]int{}
	emitted = map[int]int{}
	maxSeen := 0
	for _, e := range events { // in arrival order
		ws := windowStart(e.EventTime)
		if _, done := emitted[ws]; done {
			late = append(late, e)
			continue
		}
		open[ws]++
		maxSeen = max(maxSeen, e.EventTime)
		watermark := maxSeen - bound
		for _, s := range slices.Sorted(maps.Keys(open)) {
			if s+window <= watermark {
				emitted[s] = open[s]
				delete(open, s)
				fmt.Printf("  watermark %2d: emit [%d,%d) count=%d\\n", watermark, s, s+window, emitted[s])
			}
		}
	}
	for s, n := range open { // end of input: flush
		emitted[s] = n
	}
	return emitted, late
}

func main() {
	// Clicks in arrival order. dee's t=7 click arrives 7 s late (slow
	// network); ana's t=8 click arrives at t=31 (her phone was offline).
	events := []Event{
		{"ana", 1, 2}, {"bob", 4, 5}, {"cy", 9, 10}, {"ana", 12, 13},
		{"dee", 7, 14}, {"bob", 15, 16}, {"ana", 18, 22}, {"bob", 26, 27},
		{"ana", 8, 31}, {"cy", 29, 32}, {"bob", 33, 35},
	}
	pt := processingTime(events)
	fmt.Println("processing-time windows:", pt[0], pt[10], pt[20], pt[30])

	fmt.Println("event-time windows, watermark bound 5 s:")
	et, late := eventTime(events, 5)
	fmt.Println("event-time windows:     ", et[0], et[10], et[20], et[30])
	fmt.Println("late events (side output):", late)
}`,
    expectedOutput: `processing-time windows: 2 4 2 3
event-time windows, watermark bound 5 s:
  watermark 10: emit [0,10) count=4
  watermark 21: emit [10,20) count=3
event-time windows:      4 3 2 1
late events (side output): [{ana 8 31}]`,
  },
  walkthrough: [
    { lines: [9, 19], text: "Each event has an `EventTime` (when the click happened) and an `Arrival` (when the processor sees it). Windows are 10-second tumbling windows; `windowStart` maps a time to the start of its window." },
    { lines: [21, 29], text: "**Processing-time** counting: bucket by arrival. Simple, and never late, because the arrival clock only moves forward." },
    { lines: [31, 59], text: "**Event-time** counting with a watermark. Each event goes into the window for its event time, unless that window has already been emitted, in which case it is late. After each event the watermark (max event time seen minus the bound) is recomputed, and every open window that ends at or before it fires, in start order (`slices.Sorted(maps.Keys(open))`)." },
    { lines: [61, 68], text: "Eleven clicks in arrival order. dee's click from t=7 arrives at t=14; ana's click from t=8 arrives at t=31." },
    { lines: [69, 75], text: "The two methods disagree. Processing time puts 2, 4, 2, 3 clicks in the four windows: dee's late click is counted in [10,20). Event time gives 4, 3, 2, 1: dee's click arrived before the watermark reached 10 (bob's t=15 event moved it there), so it is counted in [0,10). ana's click arrived after [0,10) had already fired and goes to the late side output." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the simulator, push arrivals above service capacity and watch the queue grow. For a stream processor this backlog is **consumer lag**: every event in it will be processed long after its event time. Processing-time windows computed during the backlog would count events in the wrong minute.\n2. In the Go example, change the watermark bound from 5 to 25. Predict: no window fires before the input ends (the watermark never passes 10), and ana's t=8 click (arriving when the watermark is 26 - 25 = 1) now lands in [0,10), which counts 5. The late list is empty, but every result came out only at the end: completeness bought with latency.\n3. Change the watermark bound to 0. Which events become late now? dee's t=7 click arrives after ana's t=12 click moved the watermark to 12, so [0,10) has fired. Both late clicks go to the side output.\n4. Thought experiment: the processor crashes after writing the [10,20) result but before committing offsets. After restart it reprocesses those events. With an `INSERT` the count is written twice; with an upsert keyed on the window it is rewritten with the same value.",
    ),
  },
  production: md(
    "- **Monitor watermark delay and late-event counts**, not just consumer lag. A watermark stuck behind real time (often one idle or slow partition) stops every window from firing.\n- **Clock skew**: event timestamps come from devices whose clocks can be wrong. Clamp obviously bad timestamps (far future, years old) at ingestion.\n- **State size**: windows by key over high-cardinality keys, long session gaps and generous lateness all grow state. Set TTLs on state and watch memory and checkpoint size.\n- **Exactly-once effect end to end**: idempotent sinks (upserts keyed by window and key, dedup tables with event ids) are simpler and more portable than distributed transactions.\n- **Reprocessing**: keep input retained long enough to rebuild state after a bug, and make outputs overwritable so a replay corrects rather than duplicates.\n- **Partition by the aggregation key** (user, account, page) so each key's state lives in one processor instance and per-key order is preserved.",
  ),
  mistakes: [
    {
      title: 'Windowing by processing time for business metrics',
      explanation: "A 20-minute backlog after an incident moves all those events into the windows when they were processed, producing a false dip followed by a false spike. Use event time for anything that describes what happened when.",
    },
    {
      title: 'Appending window results instead of upserting',
      wrong: `INSERT INTO clicks_per_minute (minute, page, clicks) VALUES ($1, $2, $3)`,
      right: `INSERT INTO clicks_per_minute (minute, page, clicks) VALUES ($1, $2, $3)
ON CONFLICT (minute, page) DO UPDATE SET clicks = EXCLUDED.clicks`,
      explanation: "After a crash and replay, or when a late event updates a window, the same window is emitted again. An append creates duplicate rows; an upsert keyed by window and key makes the write idempotent.",
    },
    {
      title: 'Silently dropping late data',
      explanation: "Late events disappear without trace and totals never match the source of truth. Count them, send them to a side output, and decide deliberately: correct later in batch, or accept the error and measure it.",
    },
    {
      title: 'Assuming exactly-once delivery from the broker',
      explanation: "Consumers see duplicates after rebalances and restarts. Deduplicate by event id or make every effect idempotent; *exactly-once* features of frameworks cover their own state and outputs, not arbitrary side effects such as sending an email.",
    },
  ],
  bestPractices: [
    "Carry an event timestamp in every event, and window by event time for anything describing the real world.",
    "Choose the watermark bound from measured delay distributions; count and keep late events.",
    "Make sinks idempotent (upsert by window and key, dedupe by event id) so replays are safe.",
    "Partition by the aggregation key and checkpoint state together with input offsets.",
    "Alert on watermark delay, consumer lag and late-event rate.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Windows are [0,10), [10,20), … and the watermark is the max event time seen minus 3. Windows ending at or before the watermark are closed. How many events are late?',
      code: `package main

import "fmt"

func main() {
	// Event times of clicks, in arrival order. Windows are [0,10), [10,20)...
	// The watermark is max event time seen minus 3.
	times := []int{2, 8, 11, 6, 14, 9, 23}
	maxSeen, closedUpTo, late := 0, 0, 0
	for _, t := range times {
		if t < closedUpTo {
			late++
			continue
		}
		maxSeen = max(maxSeen, t)
		wm := maxSeen - 3
		closedUpTo = max(closedUpTo, wm-wm%10) // windows ending at or before wm are closed
	}
	fmt.Println("late:", late)
}`,
      answer: `late: 1`,
      explanation: "After 2, 8, 11 the watermark is 8: nothing is closed, so 6 is on time. 14 moves the watermark to 11, which closes [0,10). The 9 that arrives next belongs to a closed window: late. 23 is on time. One late event.",
    },
    {
      kind: 'mcq',
      prompt: 'Which window type gives each user a window that stays open while they are active and closes after 30 minutes of inactivity?',
      options: ['Tumbling', 'Hopping', 'Session', 'Global'],
      answer: 2,
      explanation: "Session windows are per key and defined by a gap of inactivity, so their length varies per user.",
    },
    {
      kind: 'mcq',
      prompt: 'Raising the watermark bound (max expected delay) from 5 s to 60 s mainly…',
      options: [
        'Reduces state and latency',
        'Increases result completeness, at the cost of later results and more state held',
        'Makes processing time equal event time',
        'Guarantees exactly-once delivery',
      ],
      answer: 1,
      explanation: "Windows wait longer before firing, so fewer events are late, but results come out later and more windows stay open in memory.",
    },
    {
      kind: 'mcq',
      prompt: 'A pipeline uses at-least-once delivery. Which sink design gives an exactly-once **effect** for per-minute counts?',
      options: [
        'Append each window result as a new row',
        'Upsert keyed by (minute, page), so re-emitting a window overwrites the same row',
        'Increment a counter in the database for every event',
        'Commit offsets before writing results',
      ],
      answer: 1,
      explanation: "Replays re-emit the same window results; an upsert makes that harmless. Appends and increments double-count, and committing offsets first risks losing results.",
    },
  ],
  exercises: [
    {
      id: 'b5-stream-aggregate-dedup',
      title: 'Tumbling windows with deduplication',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Aggregate(events []Event, size int) []Result`:",
        "- Group events into tumbling **event-time** windows of `size` seconds: `[0,size)`, `[size,2*size)`, …\n- Events can be redelivered: count each `ID` once (the first occurrence wins).\n- For each non-empty window return its `Start`, the `Count` of events and the `Sum` of `Amount`.\n- Return windows sorted by `Start`, regardless of input order. Times are never negative.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

type Event struct {
	ID     string // unique per real-world event; redeliveries reuse it
	Time   int    // event time in seconds, >= 0
	Amount int
}

type Result struct {
	Start, Count, Sum int
}

// Aggregate groups events into tumbling event-time windows of \`size\`
// seconds ([0,size), [size,2*size), ...), ignoring duplicate IDs (the first
// occurrence counts). It returns non-empty windows sorted by Start.
func Aggregate(events []Event, size int) []Result {
	var out []Result
	_ = slices.SortFunc[[]Result]
	// TODO
	return out
}

func main() {
	events := []Event{{"p1", 3, 10}, {"p2", 12, 5}, {"p1", 3, 10}, {"p3", 9, 1}}
	fmt.Println(Aggregate(events, 10))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

type Event struct {
	ID     string // unique per real-world event; redeliveries reuse it
	Time   int    // event time in seconds, >= 0
	Amount int
}

type Result struct {
	Start, Count, Sum int
}

// Aggregate groups events into tumbling event-time windows of \`size\`
// seconds ([0,size), [size,2*size), ...), ignoring duplicate IDs (the first
// occurrence counts). It returns non-empty windows sorted by Start.
func Aggregate(events []Event, size int) []Result {
	seen := map[string]bool{}
	byStart := map[int]*Result{}
	for _, e := range events {
		if seen[e.ID] {
			continue // redelivered: already counted
		}
		seen[e.ID] = true
		start := e.Time - e.Time%size
		r, ok := byStart[start]
		if !ok {
			r = &Result{Start: start}
			byStart[start] = r
		}
		r.Count++
		r.Sum += e.Amount
	}
	out := make([]Result, 0, len(byStart))
	for _, r := range byStart {
		out = append(out, *r)
	}
	slices.SortFunc(out, func(a, b Result) int { return a.Start - b.Start })
	return out
}

func main() {
	events := []Event{{"p1", 3, 10}, {"p2", 12, 5}, {"p1", 3, 10}, {"p3", 9, 1}}
	fmt.Println(Aggregate(events, 10))
}`,
      hints: [
        "`start := e.Time - e.Time%size` gives the window start.",
        "Keep a `map[string]bool` of seen IDs and a `map[int]*Result` keyed by window start.",
        "Collect the map values into a slice and sort it with `slices.SortFunc(out, func(a, b Result) int { return a.Start - b.Start })`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

func TestAggregate(t *testing.T) {
	tests := []struct {
		name   string
		events []Event
		size   int
		want   []Result
	}{
		{"basic", []Event{{"a", 1, 10}, {"b", 5, 20}, {"c", 12, 7}}, 10,
			[]Result{{0, 2, 30}, {10, 1, 7}}},
		{"duplicates counted once", []Event{{"a", 1, 10}, {"a", 1, 10}, {"b", 2, 1}, {"a", 1, 10}}, 10,
			[]Result{{0, 2, 11}}},
		{"boundary belongs to next window", []Event{{"a", 9, 1}, {"b", 10, 1}, {"c", 0, 1}}, 10,
			[]Result{{0, 2, 2}, {10, 1, 1}}},
		{"out of order input, sorted output", []Event{{"x", 35, 1}, {"y", 3, 2}, {"z", 21, 3}}, 10,
			[]Result{{0, 1, 2}, {20, 1, 3}, {30, 1, 1}}},
		{"gaps are omitted", []Event{{"a", 0, 1}, {"b", 50, 1}}, 25,
			[]Result{{0, 1, 1}, {50, 1, 1}}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := Aggregate(tc.events, tc.size); !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
	if got := Aggregate(nil, 10); len(got) != 0 {
		t.Fatalf("Aggregate(nil) = %v, want empty", got)
	}
}` },
      expectedOutputDescription: 'Duplicates are counted once, boundaries go to the next window, output is sorted and empty windows are omitted.',
    },
  ],
  realWorld: md(
    "- **Google's Dataflow model** paper formalizes event-time windows, watermarks, triggers and accumulation modes; it underlies Apache Beam ([The Dataflow Model, VLDB 2015](https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf)).\n- **Apache Flink** documents event time, watermarks and lateness ([Timely stream processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/)) and checkpointed state for exactly-once state semantics ([Stateful stream processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/stateful-stream-processing/)).\n- **Kafka Streams** is a client library for stream processing on Kafka topics, with windowing, state stores and exactly-once processing via Kafka transactions ([Kafka Streams](https://kafka.apache.org/documentation/streams/)).",
  ),
  goConnection: {
    lessons: ['l4-pipelines', 'l4-pipeline-cancellation', 'l4-fan-out-fan-in', 'l5-message-queues'],
    note: md(
      "A Go stream processor is a **pipeline** of goroutines connected by channels: a consumer stage reads from the broker, a keyed stage routes each event by `hash(key) % n` to one of n aggregator goroutines (so each key's state lives in exactly one goroutine and needs no lock), and a sink stage writes results with upserts. Use `context.Context` to cancel the whole pipeline on shutdown, and the standard `maps` and `slices` iterator helpers (as in the example) to emit windows in a deterministic order.",
    ),
  },
  summary: [
    'Event time is when something happened; processing time is when you saw it. They diverge under delay and replay.',
    'Tumbling, hopping and session windows group an unbounded stream into finite pieces.',
    'Watermarks decide when a window is complete enough to emit; events after that are late and need a policy.',
    'Larger lateness bounds give more complete results at higher latency and state cost.',
    'Exactly-once effect = checkpointed state with offsets + idempotent or transactional outputs over at-least-once delivery.',
  ],
  furtherReading: [
    { title: 'The Dataflow Model (VLDB 2015)', url: 'https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf', kind: 'blog', note: 'Research paper on event-time windowing and watermarks' },
    { title: 'Apache Flink: Timely Stream Processing', url: 'https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/', kind: 'official' },
    { title: 'Apache Flink: Stateful Stream Processing', url: 'https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/stateful-stream-processing/', kind: 'official' },
    { title: 'Kafka Streams', url: 'https://kafka.apache.org/documentation/streams/', kind: 'official' },
  ],
  glossary: ['sd-exactly-once', 'sd-at-least-once', 'sd-idempotency', 'sd-consumer-lag', 'sd-log-based-broker', 'sd-event-time', 'sd-watermark'],
  thinking: {
    model:
      'A stream processor answers questions about time using events that arrive late and out of order. Keep two clocks in your head, when it happened and when you saw it, and treat a watermark as a bet that you have seen almost everything up to a point.',
    questions: [
      'Is the question about when things happened (event time) or when we processed them (processing time)?',
      'What window shape fits the question: fixed buckets, overlapping buckets, or sessions of activity?',
      'How late can events arrive, and what should happen to ones that arrive after the window closed?',
      'If the job restarts or replays, will the outputs be correct or doubled?',
      'How much state does the job keep per key and per open window, and what bounds it?',
    ],
    approach: [
      "State the result you want as a query over event time, for example 'orders per minute by store'.",
      'Pick the window type and size, then the allowed lateness from measured delay data, not guesses.',
      'Decide the late-data policy explicitly: update the result, send to a side output, or drop and count.',
      'Make outputs idempotent: upsert by (key, window) instead of appending, and checkpoint state with source offsets.',
      'Watch watermark lag, late-event counts and state size as first-class metrics.',
    ],
    rulesOfThumb: [
      'Business metrics use event time; operational metrics about the pipeline itself can use processing time.',
      'Wider lateness gives more complete results but more latency and more state.',
      'Upsert window results keyed by window; appending them double-counts on replay.',
      'Never drop late data silently; at least count it.',
    ],
    misconceptions: [
      {
        myth: 'Events arrive in the order they happened.',
        reality: 'Mobile clients, retries and partitions reorder and delay them; seconds to hours of skew is normal.',
      },
      {
        myth: 'Exactly-once processing means each event is delivered once.',
        reality: 'It means the effect on state and outputs is as if once, built from checkpoints plus idempotent or transactional writes over at-least-once delivery.',
      },
    ],
    models: ['clocks-lie', 'assume-it-happens-twice', 'name-the-tradeoff'],
  },
}
