import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-processes-threads',
  moduleId: 'l4-m01-processes-threads',
  title: 'Processes, threads and the OS scheduler',
  minutes: 12,
  objectives: [
    'Explain what a process owns (address space, file descriptors) and what its threads share',
    'Describe what the kernel scheduler does and what a context switch costs',
    'Explain why one OS thread per task does not scale to tens of thousands of tasks',
    'Place a running Go program in this picture: one process, a few OS threads, many goroutines',
  ],
  skills: ['concurrency', 'cs-foundations'],
  intro: md(
    "Before goroutines make sense you need the two things the operating system gives every program: **processes** and **threads**. A process is a running program with its own private address space, open files and other resources. A thread is a single flow of execution inside a process: its own registers, program counter and stack, but the *same* memory as every other thread in that process.",
    "The kernel decides which threads run on which CPU cores and for how long. Swapping one thread off a core and another on is a **context switch**. Threads are the OS's unit of concurrency, and they are not free: each one reserves a stack, is tracked by the kernel, and costs a context switch every time it blocks or its time slice ends.",
    "Go's answer is to run **many goroutines on a few OS threads**, scheduling them itself in user space. This lesson covers the OS layer that sits underneath; the next modules build goroutines and the Go scheduler on top of it.",
  ),
  analogy: md(
    "A process is a restaurant: its own building, its own kitchen, its own pantry. Two restaurants never share ingredients unless they deliberately ship them over (inter-process communication). Threads are the cooks inside one restaurant. They share the same kitchen and pantry, which makes cooperating cheap, and also means two cooks can grab the same pan at the same moment.",
    "The kernel scheduler is the head chef assigning cooks to the limited number of stoves (CPU cores). Every time a cook is pulled off a stove and another takes over, there is clean-up and setup time: that is the context switch.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } },
    caption: md(
      "**Conceptual simulation**, not a trace of real execution. This is a preview of the Go scheduler you will study in module 5, shown here to locate the OS pieces: each **M** is an ordinary OS thread that the kernel schedules onto cores, and all of them live inside one process and share its memory. The **G**s (goroutines) are scheduled by the Go runtime on top of those threads. Change GOMAXPROCS and notice that the number of goroutines does not have to match the number of threads.",
    ),
  },
  internals: md(
    "### Process vs thread (operating system concepts)",
    "- **Process**: a virtual address space (code, heap, stacks, mapped files), a table of open file descriptors, credentials, signal handlers, and at least one thread. Processes are isolated: one cannot read another's memory without explicit sharing (pipes, sockets, shared memory segments).\n- **Thread**: a schedulable execution context inside a process: registers, program counter, a stack, and thread-local state. All threads of a process share the address space and the open files.\n- On Linux both are created by the `clone` system call with different sharing flags; the kernel schedules *threads* (tasks), not processes.",
    "### What a context switch costs",
    "Switching threads means entering the kernel, saving one thread's registers, choosing the next runnable thread, restoring its registers and returning to user mode. If the new thread belongs to a different process the kernel also switches address spaces. The direct cost is commonly measured in the order of a microsecond; the bigger indirect cost is that CPU caches and the TLB are now full of the *other* thread's data. These are rough, hardware-dependent figures, not guarantees.",
    "### Why threads are expensive at scale",
    "On Linux with glibc, a new thread's stack size defaults to the `RLIMIT_STACK` soft limit, commonly 8 MiB of reserved virtual memory (physical pages are only used when touched). Each thread is also a kernel object the scheduler must track. Ten thousand blocked connections as ten thousand threads means ten thousand stacks and constant kernel switching. That is the problem Go's design targets.",
    "### Where Go fits",
    "**Spec guarantee:** a `go` statement starts \"an independent concurrent thread of control, or goroutine, within the same address space\". So goroutines share memory exactly like threads do. The spec says nothing about OS threads.",
    "**gc implementation detail:** a Go program is one OS process. The runtime starts a small number of OS threads and multiplexes goroutines onto them. A goroutine starts with a stack of a few KiB that grows on demand, and switching between goroutines happens in user space without entering the kernel. Modules 4–6 cover how.",
  ),
  deepDive: md(
    "### Seeing the threads of a Go process",
    "On Linux each thread of a process appears as a directory under `/proc/<pid>/task`, so you can count them:",
    fence(`$ ls /proc/$(pgrep myprog)/task | wc -l`, 'text'),
    "Try it on a Go program that parks 10,000 goroutines on a channel: the count is a small number (typically single digits to low tens, depending on cores and Go version), not ten thousand. The runtime creates extra threads only when it needs them, for example when a goroutine is stuck in a blocking system call (module 4).",
    "### Processes are still useful",
    "Isolation is a feature. A crash, memory corruption or a leaked file descriptor in one process cannot hurt another. That is why browsers run tabs in separate processes and why you deploy several replicas of a service. Inside one Go service, though, goroutines are the unit of concurrency.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	// One address space: every goroutine (and every OS thread
	// running them) sees this same slice.
	squares := make([]int, 5)

	var wg sync.WaitGroup
	for i := range squares {
		wg.Add(1)
		go func() {
			defer wg.Done()
			squares[i] = i * i // each goroutine writes only its own element
		}()
	}
	wg.Wait() // wait until every writer has finished

	total := 0
	for _, v := range squares {
		total += v
	}
	fmt.Println(squares, total)
}`,
    expectedOutput: '[0 1 4 9 16] 30',
  },
  walkthrough: [
    { lines: [9, 11], text: "`squares` is ordinary memory in the process's address space. Nothing is copied when goroutines use it: like threads, they all see the same backing array." },
    { lines: [13, 20], text: "Five goroutines are started. Each writes a **different** element, so no two of them touch the same memory location. That is what makes this safe without a lock. (Goroutines get their own lessons in module 3 and `sync.WaitGroup` in module 20; here they stand in for threads.)" },
    { lines: [21, 21], text: "`wg.Wait()` blocks `main` until all five have called `Done`. It also guarantees that their writes are visible to `main` afterwards." },
    { lines: [23, 27], text: "`main` reads the results the other goroutines wrote directly into shared memory: `[0 1 4 9 16] 30`. Between two separate processes this would need a pipe, socket or file." },
  ],
  mistakes: [
    {
      title: 'Treating goroutines (or threads) as isolated like processes',
      wrong: `count := 0
for range 100 {
	go func() {
		count++ // every goroutine writes the same variable
	}()
}`,
      right: `var mu sync.Mutex
count := 0
var wg sync.WaitGroup
for range 100 {
	wg.Add(1)
	go func() {
		defer wg.Done()
		mu.Lock()
		count++
		mu.Unlock()
	}()
}
wg.Wait()`,
      explanation: "Threads and goroutines share memory; nothing protects a variable just because it is used from different goroutines. Unsynchronized writes to the same variable are a **data race** and lose updates. Either give each goroutine its own memory (as in the example) or synchronize. The [data races lesson](/lesson/l4-data-races) covers them in depth.",
    },
    {
      title: 'Believing more threads always means more speed',
      explanation: "CPU-bound work can only run as many threads at once as there are cores. Past that point, extra threads just queue for a core and add context switches. Concurrency helps most when tasks **wait** (on disks, networks, other services), because a waiting task does not need a core. Module 2 makes this precise.",
    },
    {
      title: 'Spawning processes to get parallelism inside one program',
      wrong: `// one OS process per item, just to run work in parallel
for _, f := range files {
	exec.Command("./resize", f).Start()
}`,
      right: `// goroutines inside one process, joined with a WaitGroup
var wg sync.WaitGroup
for _, f := range files {
	wg.Add(1)
	go func() {
		defer wg.Done()
		resize(f)
	}()
}
wg.Wait()`,
      explanation: "Process creation is far more expensive than starting a goroutine, and results have to cross a process boundary. Use separate processes when you want **isolation** (crash containment, different binaries), not as a parallelism mechanism.",
    },
  ],
  bestPractices: [
    "Think of a Go program as one process: all goroutines share memory, so shared data needs a clear owner or synchronization.",
    "Prefer giving each concurrent task its own data (its own slice element, its own result value) over sharing a variable.",
    "Use separate processes for isolation and fault containment, goroutines for concurrency inside a program.",
    "Treat context-switch and stack-size numbers as rough, hardware-dependent orders of magnitude; measure before relying on them.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these do two threads of the **same** process share?',
      options: [
        'Nothing; each thread has its own address space',
        'The address space (heap, globals) and open files, but each has its own stack and registers',
        'Only the stack',
        'Registers and program counter',
      ],
      answer: 1,
      explanation: "Threads share their process's memory and file descriptors. Each thread has its own execution state: registers, program counter and stack.",
    },
    {
      kind: 'mcq',
      prompt: 'A server handles 50,000 mostly idle connections with one OS thread per connection. What is the main scaling problem?',
      options: [
        'Threads cannot read from sockets',
        'Each thread reserves its own stack and is a kernel-scheduled object, so memory and context-switch overhead grow with every connection',
        'The kernel only allows one thread per process',
        'Threads cannot share memory',
      ],
      answer: 1,
      explanation: "Threads work, but each carries a stack reservation (commonly MiBs of virtual memory) and kernel bookkeeping, and every block/wake is a kernel context switch. Goroutines keep the programming model of \"one task per connection\" while avoiding most of that cost.",
    },
    {
      kind: 'predict',
      prompt: 'Goroutines share the process\'s memory. What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	names := []string{"a", "b", "c"}
	upper := make([]string, len(names))

	var wg sync.WaitGroup
	for i, n := range names {
		wg.Add(1)
		go func() {
			defer wg.Done()
			upper[i] = n + n
		}()
	}
	wg.Wait()
	fmt.Println(upper, len(upper))
}`,
      answer: '[aa bb cc] 3',
      explanation: "Each goroutine writes its own index of the shared `upper` slice, so the order in which they run does not matter. `wg.Wait()` makes all writes visible to `main` before it prints.",
    },
    {
      kind: 'mcq',
      prompt: 'According to the Go **specification**, what is a goroutine?',
      options: [
        'An OS thread created by the go statement',
        'A child process',
        'An independent concurrent thread of control within the same address space',
        'A coroutine that only runs when main yields',
      ],
      answer: 2,
      explanation: "That is the spec's wording for the go statement. Mapping goroutines to OS threads is an implementation detail of the runtime, not part of the language.",
    },
  ],
  exercises: [
    {
      id: 'l4-processes-threads-ex1',
      title: 'Split work across workers that share memory',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`ParallelSum(nums, workers)` already starts `workers` goroutines and adds up their partial results from a shared `partial` slice. Fill in the body of the goroutine: compute this worker's half-open range `[lo, hi)` of `nums` and store the sum of that range in `partial[w]`.",
        "Use chunks of `(len(nums) + workers - 1) / workers` elements. When there are more workers than numbers, some workers get an empty range. Assume `workers >= 1`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// ParallelSum sums nums using the given number of worker goroutines.
// Each worker writes only its own slot of the shared partial slice.
func ParallelSum(nums []int, workers int) int {
	partial := make([]int, workers)
	chunk := (len(nums) + workers - 1) / workers

	var wg sync.WaitGroup
	for w := range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// TODO: compute lo and hi for worker w (clamp both to len(nums))
			// and store the sum of nums[lo:hi] in partial[w].
			_ = chunk
			partial[w] = 0
		}()
	}
	wg.Wait()

	total := 0
	for _, p := range partial {
		total += p
	}
	return total
}

func main() {
	nums := []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}
	fmt.Println(ParallelSum(nums, 3))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// ParallelSum sums nums using the given number of worker goroutines.
// Each worker writes only its own slot of the shared partial slice.
func ParallelSum(nums []int, workers int) int {
	partial := make([]int, workers)
	chunk := (len(nums) + workers - 1) / workers

	var wg sync.WaitGroup
	for w := range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			lo := min(w*chunk, len(nums))
			hi := min(lo+chunk, len(nums))
			sum := 0
			for _, n := range nums[lo:hi] {
				sum += n
			}
			partial[w] = sum
		}()
	}
	wg.Wait()

	total := 0
	for _, p := range partial {
		total += p
	}
	return total
}

func main() {
	nums := []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}
	fmt.Println(ParallelSum(nums, 3))
}`,
      hints: [
        "Worker `w` starts at `w*chunk` and ends `chunk` elements later.",
        "Both bounds must be clamped with `min(..., len(nums))`, otherwise the last workers slice past the end.",
        "Sum `nums[lo:hi]` into a local variable and assign it to `partial[w]` once at the end.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestParallelSum(t *testing.T) {
	seq := func(xs []int) int {
		s := 0
		for _, x := range xs {
			s += x
		}
		return s
	}
	nums := make([]int, 103)
	for i := range nums {
		nums[i] = i*7 - 50
	}
	for _, w := range []int{1, 2, 3, 4, 7, 10, 103, 150} {
		if got, want := ParallelSum(nums, w), seq(nums); got != want {
			t.Errorf("ParallelSum(103 numbers, %d workers) = %d, want %d", w, got, want)
		}
	}
	if got := ParallelSum([]int{5}, 4); got != 5 {
		t.Errorf("ParallelSum([5], 4) = %d, want 5", got)
	}
	if got := ParallelSum(nil, 3); got != 0 {
		t.Errorf("ParallelSum(nil, 3) = %d, want 0", got)
	}
}`,
      },
      expectedOutputDescription: '`TestParallelSum` passes; `main` prints `55`.',
    },
  ],
  summary: [
    'A process owns an isolated address space and resources; its threads share that memory but each has its own stack and registers.',
    'The kernel schedules threads onto cores; a context switch costs kernel entry plus cold caches.',
    'OS threads carry large stack reservations and kernel bookkeeping, so one thread per task does not scale to huge task counts.',
    'A Go program is one process running many goroutines on a few OS threads; goroutines share memory just like threads.',
  ],
  furtherReading: [
    { title: 'Language spec: Go statements', url: 'https://go.dev/ref/spec#Go_statements', kind: 'spec' },
    { title: 'Go FAQ: Why goroutines instead of threads?', url: 'https://go.dev/doc/faq#goroutines', kind: 'official' },
    { title: 'Effective Go: Goroutines', url: 'https://go.dev/doc/effective_go#goroutines', kind: 'official' },
  ],
  glossary: ['goroutine', 'scheduler', 'concurrency', 'parallelism'],
  thinking: {
    model:
      'Processes are walls; threads are rooms without walls inside one building. Everything about threads (cheap sharing, data races, context-switch costs, memory per thread) follows from "same memory, separately scheduled", and goroutines inherit the same sharing on top of a few OS threads.',
    questions: [
      'What memory and resources do these flows of execution share?',
      'How many runnable threads are there compared with CPU cores?',
      'How often do threads block and wake, forcing context switches?',
      'What does each thread cost in stack reservation and kernel bookkeeping, multiplied by how many?',
      'Do I need the isolation of separate processes (crash containment, security), or the cheap sharing of threads?',
    ],
    approach: [
      'Draw the process boundary: everything inside shares memory; crossing it needs pipes, sockets or files.',
      'Count runnable work against cores to see whether you are CPU-bound or waiting.',
      'Estimate per-task cost: threads cost far more memory and scheduling work per task than goroutines do.',
      'Place Go in the picture: one process, roughly GOMAXPROCS threads running Go code, plus some blocked in system calls, multiplexing many goroutines.',
    ],
    rulesOfThumb: [
      'More runnable threads than cores adds context switches, not throughput, for CPU-bound work.',
      'Use separate processes when you need isolation (crash, memory, privileges), not for parallelism inside one Go program.',
      'Anything shared between threads or goroutines needs synchronization; shared memory is the default, not the exception.',
    ],
    misconceptions: [
      {
        myth: 'Goroutines are isolated from each other like processes.',
        reality: 'They share the process memory like threads. Two goroutines writing the same variable without synchronization is a data race.',
      },
    ],
    models: ['first-principles-physics', 'where-is-the-state'],
  },
}
