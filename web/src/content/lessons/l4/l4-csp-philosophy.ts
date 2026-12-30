import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-csp-philosophy',
  moduleId: 'l4-m02-concurrency-parallelism',
  title: 'Share memory by communicating',
  minutes: 10,
  objectives: [
    'Explain the Go proverb "Do not communicate by sharing memory; share memory by communicating"',
    'Describe the CSP ideas (independent processes, message passing) behind goroutines and channels',
    'Recognize ownership transfer: after sending a value, the sender stops touching it',
    'Choose between channels and a mutex for a given problem',
  ],
  skills: ['concurrency'],
  intro: md(
    "Go's concurrency model comes from Tony Hoare's **Communicating Sequential Processes** (CSP, 1978): a program is a set of independent sequential processes that interact only by passing messages. Goroutines are the processes; channels are the message paths.",
    "The Go proverb that captures it: **Do not communicate by sharing memory; instead, share memory by communicating.** Instead of many goroutines poking at one variable under a lock, one goroutine *owns* the data at a time, and ownership moves by sending it over a channel. If only the owner touches the data, no other synchronization is needed.",
    "This is a default, not a dogma. Go also ships `sync.Mutex`, and for some problems (a cache, a counter, a struct's internal state) a mutex is simpler and faster. This lesson is about knowing which one fits.",
  ),
  analogy: md(
    "A shared whiteboard that everyone edits needs a rule about who holds the marker (a mutex). A relay race needs no such rule: the baton is in exactly one runner's hand, and passing it is the synchronization. Channels pass batons.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'pipeline' } },
    caption: md(
      "**Conceptual simulation.** Each stage of this pipeline is a goroutine that owns the value it is working on and hands it to the next stage through a channel. No variable is shared between stages, so there is nothing to lock. Step through and watch a value move from one owner to the next.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 3 } },
      caption: md(
        "**Conceptual simulation** of the other style: several goroutines share one counter and take turns through a `sync.Mutex`. This is the right tool when the shared state is small and its access pattern is \"read or update in place\".",
      ),
    },
  ],
  internals: md(
    "### Where the ideas come from",
    "CSP describes systems as sequential processes composed in parallel, synchronizing on communication. Go adopted its core ideas: lightweight processes (goroutines), first-class channels (which CSP did not have; Hoare's processes named each other directly), and `select` (from CSP's guarded alternatives). The Go FAQ cites CSP as the model.",
    "### Why communicating is safer",
    "**Memory model guarantee:** a send on a channel *happens before* the corresponding receive completes. So everything the sender wrote before `ch <- v` is visible to the receiver after `<-ch`. If the sender then stops touching that data, the receiver can use it freely without a lock: the channel did the synchronization and the ownership transfer in one step.",
    "### What Go does not enforce",
    "Go has no ownership types. Sending a pointer, slice or map over a channel copies only the reference, so both goroutines can still reach the same memory. \"The sender stops using it\" is a **convention you must follow**, not a compiler rule. Breaking it is a data race.",
    "### When a mutex is the better choice",
    "The Go wiki's guidance (\"Use a sync.Mutex or a channel?\") boils down to: use channels to pass ownership of data, distribute units of work, and communicate async results; use a mutex for caches and state that many goroutines read and update in place. Use whichever makes the code simplest.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

// Style 1: share memory by communicating.
// Only the owner goroutine touches total; the others send it values.
func sumByCommunicating(nums []int) int {
	values := make(chan int)
	result := make(chan int)
	go func() { // the owner of total
		total := 0
		for v := range values {
			total += v
		}
		result <- total
	}()

	var wg sync.WaitGroup
	for _, n := range nums {
		wg.Add(1)
		go func() {
			defer wg.Done()
			values <- n * n
		}()
	}
	wg.Wait()
	close(values) // no more values: the owner's loop ends
	return <-result
}

// Style 2: share memory, protected by a mutex.
func sumWithMutex(nums []int) int {
	var mu sync.Mutex
	total := 0

	var wg sync.WaitGroup
	for _, n := range nums {
		wg.Add(1)
		go func() {
			defer wg.Done()
			mu.Lock()
			total += n * n
			mu.Unlock()
		}()
	}
	wg.Wait()
	return total
}

func main() {
	nums := []int{1, 2, 3, 4, 5}
	fmt.Println("channels:", sumByCommunicating(nums))
	fmt.Println("mutex:   ", sumWithMutex(nums))
}`,
    expectedOutput: `channels: 55
mutex:    55`,
  },
  walkthrough: [
    { lines: [10, 19], text: "One goroutine owns `total`. It is a local variable of that goroutine; nobody else can even name it. It receives values until the channel is closed, then reports the result. (Channels, `range` over a channel and `close` each get their own module; read this for the shape.)" },
    { lines: [21, 28], text: "Five goroutines each compute a square and **send** it. They never touch `total`, so there is nothing to lock." },
    { lines: [29, 31], text: "When every sender is done, `close(values)` tells the owner no more values are coming; the owner sends back the final total." },
    { lines: [34, 51], text: "The same job with shared memory: every goroutine updates `total` directly, so each update must happen while holding `mu`." },
    { lines: [53, 57], text: "Both print 55. For a single shared number the mutex version is shorter. The channel version shines when the work is a flow of values between stages." },
  ],
  mistakes: [
    {
      title: 'Using a value after sending it',
      wrong: `buf := []byte("hello")
out <- buf
buf[0] = 'J' // the receiver may be reading buf right now`,
      right: `buf := []byte("hello")
out <- buf
buf = nil // ownership moved to the receiver; allocate a new buffer if needed`,
      explanation: "A slice sent on a channel still points at the same backing array. If the sender keeps writing to it, two goroutines access the same memory without synchronization: a data race. Treat a send as handing over ownership.",
    },
    {
      title: 'Forcing channels onto state that wants a mutex',
      wrong: `// a whole goroutine + request/reply channels just to guard a map
type Cache struct{ reqs chan request }`,
      right: `type Cache struct {
	mu sync.Mutex
	m  map[string]string
}

func (c *Cache) Get(k string) (string, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, ok := c.m[k]
	return v, ok
}`,
      explanation: "A cache is shared state read and updated in place. A mutex is shorter, faster and easier to reason about than a server goroutine with request and reply channels. The proverb is a default for *flows of data*, not a ban on locks.",
    },
    {
      title: 'Mixing both styles on the same data',
      explanation: "If some goroutines update a struct under a mutex while another receives a pointer to it over a channel and writes without locking, neither style protects you. Pick one discipline per piece of data and document it (\"owned by the writer goroutine\" or \"guarded by mu\").",
    },
  ],
  bestPractices: [
    "Give every piece of shared data exactly one synchronization story: owned by one goroutine, or guarded by a named mutex.",
    "Use channels to transfer ownership, distribute work and deliver results; use a mutex for caches and in-place state.",
    "After sending a pointer, slice or map, do not touch it again unless it comes back to you.",
    "Prefer the version that is simplest to read; performance differences only matter after you measure them.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does "share memory by communicating" mean in practice?',
      options: [
        'Channels copy all data deeply, so sharing is impossible',
        'Data is owned by one goroutine at a time, and ownership moves by sending it on a channel',
        'Never use package sync',
        'Goroutines communicate through global variables',
      ],
      answer: 1,
      explanation: "The channel both transfers the data and synchronizes the two goroutines. As long as the sender stops using the data, only one goroutine accesses it at a time.",
    },
    {
      kind: 'mcq',
      prompt: 'Which of these is most naturally a `sync.Mutex` problem?',
      options: [
        'Passing parsed records from a reader stage to a writer stage',
        'Handing jobs to a pool of workers',
        'An in-memory map of session IDs that every request reads and occasionally updates',
        'Delivering the result of a background computation',
      ],
      answer: 2,
      explanation: "A shared lookup table that is read and updated in place is classic mutex territory. The other three are flows of values between goroutines, which channels express directly.",
    },
    {
      kind: 'findbug',
      prompt: 'The producer sends a batch and then keeps going. Click the line that creates a data race.',
      code: `func produce(out chan<- []int) {
	batch := make([]int, 0, 3)
	for i := range 6 {
		batch = append(batch, i)
		if len(batch) == 3 {
			out <- batch
			batch = batch[:0]
		}
	}
}`,
      bugLines: [7],
      explanation: "`batch[:0]` reuses the same backing array that was just sent. The next `append` overwrites elements the receiver may still be reading. Allocate a fresh slice instead: `batch = make([]int, 0, 3)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about the Go memory model and channels is correct?',
      options: [
        'A send happens before the corresponding receive completes, so writes before the send are visible after the receive',
        'Channels have no effect on memory visibility',
        'Only buffered channels synchronize memory',
        'A receive happens before the send starts',
      ],
      answer: 0,
      explanation: "This happens-before edge is what makes handing data over a channel safe without extra locks.",
    },
  ],
  exercises: [
    {
      id: 'l4-csp-philosophy-ex1',
      title: 'A goroutine that owns the tally',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`Tally(words)` starts one goroutine per word that sends that word on the channel `in`. A single **owner goroutine** must count how many times each word appears and send the finished map on `out`.",
        "Complete the owner: create the map, `range` over `in` (the loop ends when `in` is closed), count each word, then send the map on `out`. Only the owner may touch the map.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Tally counts words. Only the owner goroutine touches the counts map.
func Tally(words []string) map[string]int {
	in := make(chan string)
	out := make(chan map[string]int)

	go func() { // owner
		// TODO: create the map, count every word received from in,
		// then send the map on out.
		out <- nil
	}()

	var wg sync.WaitGroup
	for _, w := range words {
		wg.Add(1)
		go func() {
			defer wg.Done()
			in <- w
		}()
	}
	wg.Wait()
	close(in)
	return <-out
}

func main() {
	counts := Tally([]string{"go", "chan", "go", "select", "go"})
	fmt.Println(counts["go"], counts["chan"], counts["select"])
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Tally counts words. Only the owner goroutine touches the counts map.
func Tally(words []string) map[string]int {
	in := make(chan string)
	out := make(chan map[string]int)

	go func() { // owner
		counts := make(map[string]int)
		for w := range in {
			counts[w]++
		}
		out <- counts
	}()

	var wg sync.WaitGroup
	for _, w := range words {
		wg.Add(1)
		go func() {
			defer wg.Done()
			in <- w
		}()
	}
	wg.Wait()
	close(in)
	return <-out
}

func main() {
	counts := Tally([]string{"go", "chan", "go", "select", "go"})
	fmt.Println(counts["go"], counts["chan"], counts["select"])
}`,
      hints: [
        "Inside the owner: `counts := make(map[string]int)`.",
        "`for w := range in { counts[w]++ }` receives until `in` is closed.",
        "After the loop, `out <- counts` hands ownership of the finished map to the caller.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"testing"
)

func TestTally(t *testing.T) {
	words := []string{"a", "b", "a", "c", "a", "b"}
	for range 20 {
		words = append(words, "x")
	}
	got := Tally(words)
	want := map[string]int{"a": 3, "b": 2, "c": 1, "x": 20}
	if !maps.Equal(got, want) {
		t.Fatalf("Tally = %v, want %v", got, want)
	}
	if empty := Tally(nil); empty == nil || len(empty) != 0 {
		t.Fatalf("Tally(nil) = %v, want an empty non-nil map", empty)
	}
}`,
      },
      expectedOutputDescription: '`TestTally` passes; `main` prints `3 1 1`.',
    },
  ],
  summary: [
    'Go\'s goroutines, channels and select come from Hoare\'s CSP: independent sequential processes that interact by messages.',
    '"Share memory by communicating": one goroutine owns data at a time; a channel send moves ownership and synchronizes in one step.',
    'Go does not enforce ownership; after sending a pointer, slice or map, stop using it.',
    'Mutexes are still the right tool for caches and in-place shared state; choose whichever is simplest.',
  ],
  furtherReading: [
    { title: 'Share Memory By Communicating (Go blog)', url: 'https://go.dev/blog/codelab-share', kind: 'blog' },
    { title: 'Go FAQ: Why build concurrency on the ideas of CSP?', url: 'https://go.dev/doc/faq#csp', kind: 'official' },
    { title: 'Effective Go: Share by communicating', url: 'https://go.dev/doc/effective_go#sharing', kind: 'official' },
    { title: 'Go wiki: Use a sync.Mutex or a channel?', url: 'https://go.dev/wiki/MutexOrChannel', kind: 'official' },
    { title: 'The Go Memory Model: Channel communication', url: 'https://go.dev/ref/mem#chan', kind: 'spec' },
  ],
  glossary: ['channel', 'mutex', 'happens-before', 'memory-model', 'confinement', 'data-race'],
  thinking: {
    model:
      'For every piece of mutable data, ask "who owns it right now?". With channels, ownership travels with the message, like a relay baton: whoever holds it may touch it, and passing it is the synchronization. With a mutex, the data stays put and goroutines take turns.',
    questions: [
      'Who owns this data at each moment?',
      'Does the data flow through stages (pipeline, handoff) or sit in one place while many goroutines touch it?',
      'After I send this pointer, slice or map, does any code on the sending side still touch it?',
      'Which is simpler to read for this problem: a channel or a mutex?',
      'Am I mixing both on the same data?',
    ],
    approach: [
      'Describe the data flow in words: producer to consumer, or many readers and writers on one structure.',
      'For flows, give each stage sole ownership and pass values over channels.',
      'For shared state (caches, counters, registries), keep it in one struct with a mutex and short critical sections.',
      'Check every send: the sender must stop using what it sent.',
      'Run the tests with `-race`.',
    ],
    rulesOfThumb: [
      'Channels for transferring ownership and signalling events; mutexes for guarding state in place.',
      'A channel used only to protect a counter is usually a mutex or an atomic in disguise.',
      'Pick one synchronization style per piece of data.',
      'Go does not enforce ownership; it is a discipline you keep, and the race detector checks.',
    ],
    misconceptions: [
      {
        myth: 'Idiomatic Go code never uses mutexes.',
        reality: 'The standard library uses mutexes widely. The proverb sets a default, and a mutex is often the simplest tool for shared state.',
      },
      {
        myth: 'Sending a pointer over a channel copies the data.',
        reality: 'It copies the pointer. Both sides can still reach the same data, so the sender must stop using it.',
      },
    ],
    models: ['share-by-communicating', 'one-owner-per-resource', 'where-is-the-state'],
  },
}
