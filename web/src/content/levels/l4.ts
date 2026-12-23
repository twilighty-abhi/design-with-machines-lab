import type { Level } from '../../types/content.ts'

/**
 * LEVEL 4 structure (planned). Lesson ids are the contract for future lesson
 * files; status is derived at runtime from the lesson registry.
 */
export const level4: Level = {
  id: 'l4',
  number: 4,
  title: 'Concurrency',
  goal: 'Write correct, leak-free concurrent Go with goroutines, channels, the sync package and context.',
  objectives: [
    'Explain processes, threads, goroutines and the difference between concurrency and parallelism',
    'Describe how the Go scheduler multiplexes goroutines onto OS threads (G, M, P) and what GOMAXPROCS controls',
    'Use unbuffered and buffered channels, close, range and select correctly, including directional channel types',
    'Build worker pools, fan-in/fan-out and pipelines that shut down cleanly',
    'Protect shared state with Mutex, RWMutex, WaitGroup, Once and sync/atomic, and know when each fits',
    'Find data races and deadlocks with the race detector, tests and profiles, and avoid goroutine leaks',
    'Propagate cancellation and deadlines with context and shut programs down gracefully',
  ],
  prerequisites: ['l1', 'l2', 'l3'],
  estimatedHours: 32,
  completionCriteria: [
    'All Level 4 lessons completed',
    'Average quiz score of 70% or better',
    'At least one exercise passed in every module',
    'The race-graded exercises (data races, race detector, race conditions) pass under `go test -race` with no race reported',
    'One Level 4 project finished',
  ],
  projectIds: [
    'p-concurrent-scraper',
    'p-parallel-file-processor',
    'p-worker-pool',
    'p-url-checker',
    'p-job-system',
    'p-image-processor',
  ],
  status: 'planned',
  contentPlan: `Level 4 is the most visualization-heavy level. Every \`concurrency\` visual is a **conceptual simulation** of goroutines, channels and locks and is labeled as such in its caption; runnable examples are real Go executed in the sandbox and are labeled as real. Because goroutine interleaving is nondeterministic, examples with \`expectedOutput\` must be made deterministic (results sorted, collected through a channel, or ordered by synchronization); otherwise they set \`nondeterministic: true\` and quizzes avoid predicting their output.

### Visualizations by module group
- **Foundations (m01–m06)**: \`concurrency\` scenario \`goroutines\` (main exiting kills goroutines; WaitGroup fix) and \`scheduler\` (G-M-P run queues, adjustable GOMAXPROCS). \`exec\` traces show goroutine stacks starting small and growing. m06 notes container-aware GOMAXPROCS (Go 1.25).
- **Channels (m07–m13)**: \`unbuffered\`, \`buffered\` (adjustable \`buffer\`), \`close-range\` and \`select\` scenarios; \`deadlock\` scenario for the "all goroutines are asleep" failure. m12 notes that channels created by package time are always unbuffered since Go 1.27 (the asynctimerchan GODEBUG was removed).
- **Patterns (m14–m16, m29)**: \`worker-pool\` (adjustable \`workers\`), \`fan-in\` and \`pipeline\` scenarios.
- **Synchronization (m17–m25)**: \`race\` vs \`mutex\` scenarios side by side (lost updates, then the fix); \`deadlock\` for lock ordering; \`exec\` traces for sync.Once and atomic counters.
- **Cancellation and shutdown (m26–m28)**: \`select\` scenario with a timeout branch; \`http\` viz with a middleware chain for request-scoped context in m28.
- **Mistakes (m30)**: replays \`race\`, \`deadlock\` and \`goroutines\` scenarios as find-the-bug drills.

### Exercises
- Foundations: \`predict\` and \`mcq\` quizzes on scheduling and goroutine lifetime; \`complete\` exercises graded by \`output\` with deterministic results.
- Channels and patterns: \`challenge\` exercises graded by \`test\` (a main_test.go checks results and that every goroutine finishes); \`findbug\` questions for missing close, double close and nil-channel blocking.
- Synchronization: \`debug\` exercises that start with a data race or deadlock; \`test\` checks run with \`-race\`. testing/synctest (GA in Go 1.25; synctest.Sleep added in Go 1.27) is used to test timeouts with a virtual clock so tests stay fast and deterministic.
- Context and shutdown: \`test\`-graded exercises that assert cancellation is observed within a deadline.

### Authoring order
1. m03, m07, m08, m09, m20 (the minimum to write any correct concurrent program).
2. m10–m13, m18, m23, m25, m24 (channels in depth, then races and deadlocks while they are fresh).
3. m14–m16 patterns, then m26–m28 context and shutdown.
4. m01, m02, m04–m06 conceptual background, then m17, m19, m21, m22.
5. m29 patterns catalogue and m30 common mistakes last, since they reference every earlier module.`,
  modules: [
    {
      id: 'l4-m01-processes-threads',
      number: 1,
      title: 'Processes vs threads',
      summary: 'What the OS gives you: processes, threads, context switches, and why threads are expensive.',
      concepts: ['Process', 'Thread', 'Address space', 'Context switch', 'Kernel scheduling', 'Thread stack size'],
      dependsOn: ['l1-m8-functions'],
      lessons: [
        { id: 'l4-processes-threads', title: 'Processes, threads and the OS scheduler', summary: 'Isolation, shared memory, and what a context switch actually costs.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m02-concurrency-parallelism',
      number: 2,
      title: 'Concurrency vs parallelism',
      summary: 'Structuring independent work vs executing it simultaneously, and why Go optimizes for the former.',
      concepts: ['Concurrency', 'Parallelism', 'CSP', 'Independent tasks', 'Amdahl’s law', 'I/O-bound vs CPU-bound'],
      dependsOn: ['l4-m01-processes-threads'],
      lessons: [
        { id: 'l4-concurrency-vs-parallelism', title: 'Concurrency is not parallelism', summary: 'Composition of independent work vs simultaneous execution, with timelines.', minutes: 12, status: 'planned' },
        { id: 'l4-csp-philosophy', title: 'Share memory by communicating', summary: 'The CSP roots of goroutines and channels and when shared memory is still the right call.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l4-m03-goroutines',
      number: 3,
      title: 'Goroutines',
      summary: 'Starting goroutines with the go statement, their lifetime, and why main must wait for them.',
      concepts: ['go statement', 'Goroutine lifetime', 'main exit', 'Closures in goroutines', 'Per-iteration loop variables (Go 1.22)'],
      dependsOn: ['l4-m02-concurrency-parallelism', 'l1-m8-functions'],
      lessons: [
        { id: 'l4-goroutines-intro', title: 'Starting goroutines', summary: 'The go statement, evaluation of arguments, and what happens when main returns.', minutes: 14, status: 'planned' },
        { id: 'l4-goroutines-closures', title: 'Goroutines and closures', summary: 'Capturing variables safely; per-iteration loop variables since Go 1.22.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m04-goroutine-internals',
      number: 4,
      title: 'How goroutines work',
      summary: 'Small growable stacks, cheap creation, and how blocking goroutines are parked instead of blocking threads.',
      concepts: ['Growable stacks', 'Goroutine creation cost', 'Parking', 'Network poller', 'Blocking syscalls', 'No goroutine IDs'],
      dependsOn: ['l4-m03-goroutines'],
      lessons: [
        { id: 'l4-goroutine-stacks', title: 'Goroutine stacks and cost', summary: 'Why a goroutine starts with a few KB of stack and how it grows (gc implementation detail).', minutes: 12, status: 'planned' },
        { id: 'l4-goroutine-blocking', title: 'What happens when a goroutine blocks', summary: 'Parking on channels and locks, the netpoller, and syscalls handing off the thread.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m05-scheduler',
      number: 5,
      title: 'The Go scheduler',
      summary: 'The G-M-P model: goroutines, OS threads and processors, run queues, work stealing and preemption.',
      concepts: ['G, M, P', 'Local and global run queues', 'Work stealing', 'Asynchronous preemption', 'runtime.Gosched'],
      dependsOn: ['l4-m04-goroutine-internals'],
      lessons: [
        { id: 'l4-scheduler-gmp', title: 'The G-M-P model', summary: 'How runnable goroutines are placed on P run queues and executed by Ms.', minutes: 16, status: 'planned' },
        { id: 'l4-scheduler-preemption', title: 'Work stealing and preemption', summary: 'Idle Ps steal work; tight loops are preempted asynchronously.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m06-gomaxprocs',
      number: 6,
      title: 'GOMAXPROCS',
      summary: 'How many goroutines run Go code simultaneously, its default, and container-aware defaults since Go 1.25.',
      concepts: ['GOMAXPROCS', 'runtime.NumCPU', 'runtime.GOMAXPROCS', 'Container-aware default (Go 1.25)', 'cgroup CPU limits'],
      dependsOn: ['l4-m05-scheduler'],
      lessons: [
        { id: 'l4-gomaxprocs', title: 'GOMAXPROCS and CPU limits', summary: 'What it limits (Ps, not threads), the cgroup-aware default since Go 1.25, and when to override it.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m07-channels',
      number: 7,
      title: 'Channels',
      summary: 'Typed conduits that both transfer values and synchronize goroutines.',
      concepts: ['chan T', 'make(chan T)', 'Send and receive', 'Channel as synchronization', 'nil channels', 'Ownership'],
      dependsOn: ['l4-m03-goroutines'],
      lessons: [
        { id: 'l4-channels-intro', title: 'Channels: communicating between goroutines', summary: 'Creating channels, sending and receiving, and the happens-before edge they create.', minutes: 16, status: 'planned' },
        { id: 'l4-channels-ownership', title: 'Channel ownership', summary: 'Who creates, writes, closes and reads a channel, and why it matters.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l4-m08-buffered-unbuffered',
      number: 8,
      title: 'Buffered and unbuffered channels',
      summary: 'Rendezvous vs queue semantics, capacity, and when a buffer helps or hides bugs.',
      concepts: ['Unbuffered (synchronous)', 'Buffered capacity', 'len and cap of channels', 'Backpressure', 'Semaphore channels'],
      dependsOn: ['l4-m07-channels'],
      lessons: [
        { id: 'l4-unbuffered-channels', title: 'Unbuffered channels', summary: 'Send blocks until a receiver is ready: a handoff, not a queue.', minutes: 12, status: 'planned' },
        { id: 'l4-buffered-channels', title: 'Buffered channels', summary: 'Capacity, blocking when full or empty, and using a buffer as a semaphore.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m09-send-receive',
      number: 9,
      title: 'Sending and receiving',
      summary: 'Blocking rules for send and receive, the comma-ok receive, and nil-channel behavior.',
      concepts: ['ch <- v', '<-ch', 'v, ok := <-ch', 'Blocking rules', 'nil channel blocks forever', 'Value copies'],
      dependsOn: ['l4-m08-buffered-unbuffered'],
      lessons: [
        { id: 'l4-send-receive-rules', title: 'Send and receive rules', summary: 'Every case of blocking, proceeding and panicking, in one table.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m10-closing-channels',
      number: 10,
      title: 'Closing channels',
      summary: 'close as a broadcast "no more values" signal, and the rules that make it panic.',
      concepts: ['close', 'Receive from closed channel', 'Panic on send to closed', 'Panic on double close', 'Only the sender closes', 'Done channels'],
      dependsOn: ['l4-m09-send-receive'],
      lessons: [
        { id: 'l4-closing-channels', title: 'Closing channels', summary: 'What close means, who should call it, and the two ways it panics.', minutes: 12, status: 'planned' },
        { id: 'l4-done-channels', title: 'Broadcast with a closed channel', summary: 'Using close(done) to signal many goroutines at once.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l4-m11-range-channels',
      number: 11,
      title: 'Range over channels',
      summary: 'Receiving until a channel is closed with for range, and generator-style producers.',
      concepts: ['for v := range ch', 'Termination on close', 'Generators', 'Producer/consumer'],
      dependsOn: ['l4-m10-closing-channels', 'l1-m7-control-flow'],
      lessons: [
        { id: 'l4-range-channels', title: 'Ranging over a channel', summary: 'Consume until close; forgetting to close is a deadlock or a leak.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m12-select',
      number: 12,
      title: 'select',
      summary: 'Waiting on several channel operations at once, with default, timeouts and nil-channel tricks.',
      concepts: ['select', 'Random choice among ready cases', 'default (non-blocking)', 'time.After', 'Disabling cases with nil', 'for-select loop'],
      dependsOn: ['l4-m11-range-channels'],
      lessons: [
        { id: 'l4-select-basics', title: 'select: waiting on many channels', summary: 'How select chooses, non-blocking operations with default, and the for-select loop.', minutes: 14, status: 'planned' },
        { id: 'l4-select-timeouts', title: 'Timeouts and tickers in select', summary: 'time.After, time.NewTimer and Ticker; time channels are unbuffered since Go 1.27.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m13-channel-directions',
      number: 13,
      title: 'Channel directions',
      summary: 'Send-only and receive-only channel types that let the compiler enforce ownership.',
      concepts: ['chan<- T', '<-chan T', 'Implicit conversion to directional', 'API design with directions'],
      dependsOn: ['l4-m12-select'],
      lessons: [
        { id: 'l4-channel-directions', title: 'Directional channel types', summary: 'chan<- and <-chan in function signatures, and the compile errors they catch.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l4-m14-worker-pools',
      number: 14,
      title: 'Worker pools',
      summary: 'A fixed number of goroutines consuming a jobs channel and producing results.',
      concepts: ['Jobs channel', 'Results channel', 'Bounded concurrency', 'Closing results after workers finish', 'Error collection'],
      dependsOn: ['l4-m13-channel-directions', 'l4-m20-waitgroup'],
      lessons: [
        { id: 'l4-worker-pool', title: 'Building a worker pool', summary: 'N workers, a jobs channel, a results channel, and closing them in the right order.', minutes: 16, status: 'planned' },
        { id: 'l4-worker-pool-errors', title: 'Errors and results in worker pools', summary: 'Returning errors with results and stopping early on failure.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m15-fan-in-fan-out',
      number: 15,
      title: 'Fan-out and fan-in',
      summary: 'Distributing work across goroutines and merging many channels into one.',
      concepts: ['Fan-out', 'Fan-in / merge', 'WaitGroup-closed output', 'Ordering is lost'],
      dependsOn: ['l4-m14-worker-pools'],
      lessons: [
        { id: 'l4-fan-out-fan-in', title: 'Fan-out and fan-in', summary: 'Splitting work and merging results with a WaitGroup that closes the output.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m16-pipelines',
      number: 16,
      title: 'Pipelines',
      summary: 'Chaining stages connected by channels, with cancellation so no stage leaks.',
      concepts: ['Stages', 'Generator stage', 'Bounded parallelism per stage', 'Cancellation with done/context', 'Leak-free shutdown'],
      dependsOn: ['l4-m15-fan-in-fan-out'],
      lessons: [
        { id: 'l4-pipelines', title: 'Pipelines of stages', summary: 'Composing stage functions that take and return channels.', minutes: 16, status: 'planned' },
        { id: 'l4-pipeline-cancellation', title: 'Stopping a pipeline early', summary: 'Why abandoned stages leak, and how a done channel or context fixes it.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m17-synchronization',
      number: 17,
      title: 'Synchronization',
      summary: 'Happens-before, shared memory vs message passing, and a map of the sync package.',
      concepts: ['Happens-before', 'Shared state', 'Critical section', 'sync package overview', 'Channels vs locks'],
      dependsOn: ['l4-m07-channels'],
      lessons: [
        { id: 'l4-sync-overview', title: 'Synchronizing shared state', summary: 'Why unsynchronized access is broken, and choosing between channels and locks.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m18-mutex',
      number: 18,
      title: 'Mutex',
      summary: 'Mutual exclusion with sync.Mutex: Lock, Unlock, defer, and keeping critical sections small.',
      concepts: ['sync.Mutex', 'Lock / Unlock', 'defer Unlock', 'Zero value is usable', 'Never copy a Mutex', 'TryLock (rarely)'],
      dependsOn: ['l4-m17-synchronization', 'l2-m12-value-pointer-semantics'],
      lessons: [
        { id: 'l4-mutex', title: 'Protecting state with sync.Mutex', summary: 'Guarding a counter and a map; embedding a mutex next to the data it protects.', minutes: 14, status: 'planned' },
        { id: 'l4-mutex-pitfalls', title: 'Mutex pitfalls', summary: 'Copying locks (go vet copylocks), holding locks across I/O, and re-locking.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m19-rwmutex',
      number: 19,
      title: 'RWMutex',
      summary: 'Many readers or one writer, and when an RWMutex is actually faster than a Mutex.',
      concepts: ['sync.RWMutex', 'RLock / RUnlock', 'Writer preference', 'Read-heavy workloads', 'No lock upgrades'],
      dependsOn: ['l4-m18-mutex'],
      lessons: [
        { id: 'l4-rwmutex', title: 'Readers and writers with RWMutex', summary: 'Concurrent reads, exclusive writes, and why upgrading a read lock deadlocks.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m20-waitgroup',
      number: 20,
      title: 'WaitGroup',
      summary: 'Waiting for a group of goroutines, the Add/Done/Wait contract, and WaitGroup.Go (Go 1.25).',
      concepts: ['sync.WaitGroup', 'Add before go', 'Done', 'Wait', 'WaitGroup.Go (Go 1.25)', 'Pass by pointer'],
      dependsOn: ['l4-m03-goroutines'],
      lessons: [
        { id: 'l4-waitgroup', title: 'Waiting with sync.WaitGroup', summary: 'Add, Done and Wait, and the race of calling Add inside the goroutine.', minutes: 12, status: 'planned' },
        { id: 'l4-waitgroup-go', title: 'WaitGroup.Go', summary: 'The Go 1.25 method that pairs Add and Done for you, and the waitgroupgo modernizer in go fix.', minutes: 8, status: 'planned' },
      ],
    },
    {
      id: 'l4-m21-once',
      number: 21,
      title: 'Once',
      summary: 'Running initialization exactly once with sync.Once and the OnceFunc/OnceValue helpers (Go 1.21).',
      concepts: ['sync.Once', 'Do', 'Lazy initialization', 'sync.OnceFunc', 'sync.OnceValue', 'sync.OnceValues'],
      dependsOn: ['l4-m18-mutex'],
      lessons: [
        { id: 'l4-once', title: 'Lazy initialization with sync.Once', summary: 'Once.Do semantics, panics inside Do, and OnceValue for cached results.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m22-atomics',
      number: 22,
      title: 'Atomics',
      summary: 'Lock-free operations on single values with sync/atomic’s typed API.',
      concepts: ['atomic.Int64', 'atomic.Bool', 'atomic.Pointer[T]', 'Load / Store / Add / CompareAndSwap', 'atomic.Value', 'When atomics are not enough'],
      dependsOn: ['l4-m18-mutex'],
      lessons: [
        { id: 'l4-atomics', title: 'sync/atomic typed values', summary: 'Counters and flags with atomic.Int64 and atomic.Bool, and compare-and-swap loops.', minutes: 14, status: 'planned' },
        { id: 'l4-atomics-limits', title: 'When to use atomics (and when not)', summary: 'Single-word state only; invariants across fields need a mutex.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l4-m23-race-conditions',
      number: 23,
      title: 'Race conditions',
      summary: 'Data races vs logical race conditions, lost updates, and why racy programs have undefined behavior.',
      concepts: ['Data race', 'Race condition', 'Lost update', 'Check-then-act', 'Torn reads', 'Concurrent map writes fatal error'],
      dependsOn: ['l4-m17-synchronization'],
      lessons: [
        { id: 'l4-data-races', title: 'Data races', summary: 'Visualizing counter++ lost updates and the runtime’s concurrent map write check.', minutes: 14, status: 'planned' },
        { id: 'l4-race-conditions', title: 'Race conditions beyond data races', summary: 'Check-then-act bugs that remain even when every access is locked.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m24-deadlocks',
      number: 24,
      title: 'Deadlocks',
      summary: 'Goroutines waiting on each other forever: detection, lock ordering and channel deadlocks.',
      concepts: ['fatal error: all goroutines are asleep', 'Partial deadlock', 'Lock ordering', 'Unbuffered send with no receiver', 'Livelock and starvation'],
      dependsOn: ['l4-m18-mutex', 'l4-m09-send-receive'],
      lessons: [
        { id: 'l4-deadlocks', title: 'Deadlocks and how to avoid them', summary: 'The runtime’s global deadlock check, partial deadlocks it can’t see, and consistent lock order.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m25-race-detector',
      number: 25,
      title: 'The race detector',
      summary: 'Finding data races at run time with -race, reading its reports, and its limits.',
      concepts: ['go test -race', 'go run -race', 'Reading race reports', 'Coverage-dependent detection', 'Overhead', 'CGO requirement'],
      dependsOn: ['l4-m23-race-conditions', 'l3-m22-testing'],
      lessons: [
        { id: 'l4-race-detector', title: 'Using the race detector', summary: 'Running with -race, decoding the two stacks in a report, and why it only finds races that execute.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m26-context-cancellation',
      number: 26,
      title: 'Context cancellation',
      summary: 'Propagating cancellation through goroutine trees with context.Context.',
      concepts: ['context.WithCancel', 'ctx.Done()', 'ctx.Err()', 'context.Cause', 'WithCancelCause', 'context.AfterFunc', 'Context as first parameter'],
      dependsOn: ['l3-m14-context', 'l4-m12-select'],
      lessons: [
        { id: 'l4-context-cancel', title: 'Cancelling goroutines with context', summary: 'Selecting on ctx.Done() and returning ctx.Err() in workers.', minutes: 14, status: 'planned' },
        { id: 'l4-context-cause', title: 'Cancellation causes and AfterFunc', summary: 'WithCancelCause, context.Cause and running cleanup with context.AfterFunc.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l4-m27-timeouts-deadlines',
      number: 27,
      title: 'Timeouts and deadlines',
      summary: 'Bounding how long work may take with WithTimeout/WithDeadline and timers.',
      concepts: ['context.WithTimeout', 'context.WithDeadline', 'WithTimeoutCause', 'context.DeadlineExceeded', 'time.Timer', 'Always call cancel'],
      dependsOn: ['l4-m26-context-cancellation'],
      lessons: [
        { id: 'l4-timeouts', title: 'Timeouts and deadlines', summary: 'Deadline propagation through calls, defer cancel(), and testing timeouts with testing/synctest.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m28-graceful-shutdown',
      number: 28,
      title: 'Graceful shutdown',
      summary: 'Catching signals, stopping intake, draining in-flight work and exiting cleanly.',
      concepts: ['os/signal.NotifyContext', 'SIGINT / SIGTERM', 'Draining workers', 'Shutdown timeout', 'http.Server.Shutdown'],
      dependsOn: ['l4-m27-timeouts-deadlines', 'l4-m14-worker-pools'],
      lessons: [
        { id: 'l4-graceful-shutdown', title: 'Graceful shutdown of concurrent programs', summary: 'signal.NotifyContext, stop accepting work, drain, then exit with a deadline.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l4-m29-concurrency-patterns',
      number: 29,
      title: 'Concurrency patterns',
      summary: 'A catalogue of proven patterns: errgroup, semaphores, rate limiting, request coalescing, and testing them.',
      concepts: ['errgroup (golang.org/x/sync)', 'Semaphore channels', 'time.Ticker rate limiting', 'sync.Cond', 'Testing with testing/synctest (Go 1.25)', 'synctest.Sleep (Go 1.27)'],
      dependsOn: ['l4-m16-pipelines', 'l4-m26-context-cancellation', 'l4-m21-once'],
      lessons: [
        { id: 'l4-errgroup-semaphore', title: 'errgroup and bounded concurrency', summary: 'golang.org/x/sync/errgroup with SetLimit vs a hand-rolled semaphore channel.', minutes: 14, status: 'planned' },
        { id: 'l4-synctest', title: 'Testing concurrent code with testing/synctest', summary: 'Bubbles, virtual time, synctest.Wait and the Go 1.27 synctest.Sleep helper.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l4-m30-common-mistakes',
      number: 30,
      title: 'Common concurrency mistakes',
      summary: 'Goroutine leaks, loop-variable capture, unclosed channels, copied locks and how to find them.',
      concepts: ['Goroutine leaks', 'goroutineleak profile (Go 1.27)', 'Loop variable capture before Go 1.22', 'Copying sync types', 'Unbounded goroutines', 'Ignoring ctx'],
      dependsOn: ['l4-m29-concurrency-patterns', 'l4-m24-deadlocks', 'l4-m25-race-detector'],
      lessons: [
        { id: 'l4-goroutine-leaks', title: 'Goroutine leaks', summary: 'Blocked-forever goroutines and finding them with the goroutineleak profile, GA in Go 1.27.', minutes: 14, status: 'planned' },
        { id: 'l4-mistakes-catalogue', title: 'A catalogue of concurrency bugs', summary: 'Find-the-bug drills: loop variables, Add inside goroutines, double close, copied mutexes.', minutes: 16, status: 'planned' },
      ],
    },
  ],
}
