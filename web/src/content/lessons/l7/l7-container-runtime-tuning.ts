import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-container-runtime-tuning',
  moduleId: 'l7-m17-containerized-go',
  title: 'Go runtime inside containers',
  minutes: 14,
  objectives: [
    'Explain how Go 1.25+ derives the default GOMAXPROCS from cgroup CPU limits, and when it does not',
    'Set GOMEMLIMIT relative to the container memory limit, leaving headroom for non-heap memory',
    'Recognize CPU throttling and OOM kills as symptoms of a runtime/container mismatch',
    'Make sure SIGTERM reaches the Go process and triggers a graceful shutdown',
  ],
  skills: ['production', 'performance', 'cloud'],
  intro: md(
    "The Go runtime makes two big decisions on its own: how many OS threads run Go code at once (`GOMAXPROCS`) and when to collect garbage (`GOGC`, `GOMEMLIMIT`). Outside a container, it bases them on the machine. Inside a container, the machine isn't the budget; the **cgroup limits** are.",
    "Before Go 1.25, a container limited to 2 CPUs on a 64-core node got `GOMAXPROCS=64`. The runtime ran up to 64 threads of Go code, burned through its CPU quota early in each scheduling period and was **throttled** for the rest, causing latency spikes. Since Go 1.25 the default `GOMAXPROCS` considers the CPU limit and updates it if the limit changes.",
    "Memory has no automatic equivalent: the GC doesn't read the container's memory limit. If the heap grows past it, the kernel **OOM-kills** the process with no Go stack trace. `GOMEMLIMIT` (Go 1.19) tells the GC about the budget. And finally, a container is stopped with `SIGTERM`; if the Go process never sees it, every deploy drops requests.",
  ),
  analogy: md(
    "A container is a rented kitchen with a meter. `GOMAXPROCS` is how many cooks you hire. Hire 64 cooks for a kitchen metered at 2 stoves' worth of gas and they use the whole hour's allowance in the first few minutes, then stand around until the meter resets (throttling). `GOMEMLIMIT` is telling the dishwasher how big the sink is, so they wash dishes before it overflows rather than after (OOM). `SIGTERM` is the landlord knocking ten minutes before closing; if nobody's at the door to hear it, the lights simply go out mid-service.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 2 } },
    caption: md(
      "The G-M-P scheduler (a conceptual model). `GOMAXPROCS` is the number of P's: the slots in which goroutines run Go code in parallel. In a container with a 2-CPU limit, Go 1.25+ defaults to 2 P's, so the runtime never tries to use more CPU in parallel than the quota allows. Change the worker count to see how goroutines queue on fewer or more P's.",
    ),
  },
  internals: md(
    "### Default GOMAXPROCS (Go 1.25+, Linux)",
    "The runtime's rule (from `runtime/cgroup_linux.go` in Go 1.27.5): the default is the minimum of (a) the logical CPUs available to the process (CPU affinity) and (b) the cgroup CPU **limit** (quota ÷ period), where a limit below 2 is raised to 2 and any fraction is rounded **up**. So a 1.5-CPU limit gives 2, and a 0.5-CPU limit also gives 2. The runtime re-checks periodically and adjusts if the limit or affinity changes.",
    "- It uses the CPU **limit**, not the CPU **request**. A Kubernetes pod with only `requests.cpu` set gets the node's CPU count.\n- Setting the `GOMAXPROCS` environment variable, or calling `runtime.GOMAXPROCS(n)`, overrides the default and turns off automatic updates. `runtime.SetDefaultGOMAXPROCS()` (Go 1.25) restores them.\n- The behaviour is controlled by the `containermaxprocs` and `updatemaxprocs` GODEBUG settings, whose defaults follow the `go` line in the **main module's** `go.mod`. A service whose `go.mod` says `go 1.24` keeps the old behaviour even when built with Go 1.27.",
    "### GOMEMLIMIT",
    "`GOMEMLIMIT` is a **soft** limit on the total memory the Go runtime manages (heap, goroutine stacks, runtime metadata), not just the live heap. As usage approaches it, the GC runs more often regardless of `GOGC`. To avoid a death spiral where the program does nothing but GC, the runtime caps GC CPU use at roughly 50% when the limit forces collections; past that, memory is allowed to exceed the limit. It doesn't include memory outside the Go runtime (cgo allocations, memory-mapped files), and the kernel also counts things like page cache against the container. So set it below the container limit, commonly at 90–95% of it.",
    "Set it with the `GOMEMLIMIT` environment variable (`GOMEMLIMIT=460MiB`, units `B`, `KiB`, `MiB`, `GiB`, `TiB`) or with `debug.SetMemoryLimit(bytes)` at startup. Unlike GOMAXPROCS, Go doesn't derive it from cgroups automatically.",
    "### Signals and PID 1",
    "`docker stop` and Kubernetes send `SIGTERM`, wait (10 s in Docker, `terminationGracePeriodSeconds`, default 30 s, in Kubernetes), then send `SIGKILL`.",
    "- With **exec form** (`ENTRYPOINT [\"/api\"]`) your binary is PID 1 and receives `SIGTERM`.\n- With **shell form** (`ENTRYPOINT /api`) the image runs `/bin/sh -c`, and the shell is PID 1. It usually doesn't forward `SIGTERM`, so your process is `SIGKILL`ed after the grace period.\n- A Go program that hasn't called `signal.Notify` for `SIGTERM` exits immediately. The runtime even special-cases PID 1, which the kernel protects from default signal actions, by calling `exit(128+signal)` (exit code 143). Either way, in-flight requests are cut off. Handle `SIGTERM` and drain with `http.Server.Shutdown`.",
  ),
  deepDive: md(
    "### Kubernetes resources and the runtime",
    fence(`containers:
  - name: api
    image: registry.example.com/orders-api:1.4.2
    resources:
      requests:
        cpu: "500m"
        memory: 512Mi
      limits:
        cpu: "2"
        memory: 512Mi
    env:
      - name: GOMEMLIMIT
        value: "460MiB"   # ~90% of the 512Mi limit`, 'yaml fragment'),
    "Here Go 1.25+ picks `GOMAXPROCS=2` from the CPU limit. Many teams run **without** CPU limits (only requests) to avoid throttling altogether. In that case the default is the node's CPU count. That's fine for throughput, but on large nodes consider setting `GOMAXPROCS` to roughly the request so the runtime's parallelism matches what the scheduler guarantees.",
    "If you'd rather compute the memory limit than hard-code it, the Downward API can expose the container's limit as an environment variable for your `main` to read:",
    fence(`env:
  - name: MEMORY_LIMIT_BYTES
    valueFrom:
      resourceFieldRef:
        resource: limits.memory`, 'yaml fragment'),
    "### Minimal signal handling",
    fence(`func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()

	srv := &http.Server{Addr: ":8080", Handler: newMux()}
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	<-ctx.Done() // SIGTERM received
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown: %v", err)
	}
}`),
    "The Kubernetes lesson adds readiness and the drain delay. If your process starts child processes, PID 1 also has to reap them; `docker run --init` or a tiny init such as tini handles that.",
    "### Diagnosing",
    "- **Throttling:** in Kubernetes, the cgroup's `cpu.stat` file shows `nr_throttled` and `throttled_usec`. Rising values with idle-looking CPU graphs mean bursts exceed the quota.\n- **OOM kills:** `kubectl describe pod` shows `Last State: Terminated, Reason: OOMKilled` and exit code 137 (128+9). Compare with the Go runtime's `/memory/classes/total:bytes` metric from `runtime/metrics`.\n- **Current values:** `runtime.GOMAXPROCS(0)` reads without changing; `debug.SetMemoryLimit(-1)` reads the memory limit. Log both at startup.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime/debug"
	"strconv"
	"strings"
)

// memLimit turns the contents of cgroup v2 memory.max into a GOMEMLIMIT
// that leaves headroom (a fraction, e.g. 0.10) for non-heap memory.
// "max" means the container has no memory limit.
func memLimit(memoryMax string, headroom float64) (int64, bool, error) {
	s := strings.TrimSpace(memoryMax)
	if s == "max" {
		return 0, false, nil
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return 0, false, fmt.Errorf("parse memory.max: %w", err)
	}
	return int64(float64(n) * (1 - headroom)), true, nil
}

func main() {
	for _, content := range []string{"536870912\\n", "max\\n", "lots"} {
		limit, ok, err := memLimit(content, 0.10)
		fmt.Printf("%-12q limit=%d ok=%v err=%v\\n", content, limit, ok, err)
	}

	// Apply it the way main() would at startup (unless GOMEMLIMIT is set).
	limit, _, _ := memLimit("536870912", 0.10)
	debug.SetMemoryLimit(limit)
	current := debug.SetMemoryLimit(-1) // a negative value only reads
	fmt.Printf("GOMEMLIMIT now %d bytes (%.0f MiB)\\n", current, float64(current)/(1<<20))
}`,
    expectedOutput: `"536870912\\n" limit=483183820 ok=true err=<nil>
"max\\n"      limit=0 ok=false err=<nil>
"lots"       limit=0 ok=false err=parse memory.max: strconv.ParseInt: parsing "lots": invalid syntax
GOMEMLIMIT now 483183820 bytes (461 MiB)`,
  },
  walkthrough: [
    { lines: [10, 13], text: "On cgroup v2, a container's memory limit is the content of `/sys/fs/cgroup/memory.max`: a byte count, or `max` when unlimited. The function takes the file's content as a string so it can be tested without a real cgroup." },
    { lines: [14, 21], text: "File contents end with a newline, so trim first. `max` is reported as \"no limit\" rather than an error, and garbage is a wrapped error." },
    { lines: [22, 22], text: "Leave headroom: the Go limit covers only memory the runtime manages, while the kernel counts everything in the cgroup. 10% of 512 MiB leaves about 51 MiB for the rest." },
    { lines: [26, 29], text: "Three inputs: a 512 MiB limit, no limit, and an unparseable value. `%-12q` quotes and pads so the columns line up." },
    { lines: [31, 35], text: "`debug.SetMemoryLimit` applies the limit at run time and returns the previous one; passing a negative value only reads the current limit. In a real service, skip this if the operator set `GOMEMLIMIT` explicitly, and log the value you chose." },
  ],
  mistakes: [
    {
      title: 'Shell-form ENTRYPOINT swallowing SIGTERM',
      wrong: `ENTRYPOINT /api -addr :8080`,
      right: `ENTRYPOINT ["/api", "-addr", ":8080"]`,
      explanation: "Shell form runs `/bin/sh -c '/api -addr :8080'` with the shell as PID 1, and the shell typically doesn't forward `SIGTERM`. Every deploy then waits out the grace period and `SIGKILL`s your process mid-request. (On distroless there's no `/bin/sh`, so the container just fails to start.) Use exec form.",
    },
    {
      title: 'Setting GOMEMLIMIT equal to the container limit',
      wrong: `env:
  - name: GOMEMLIMIT
    value: "512MiB"   # limit is also 512Mi`,
      right: `env:
  - name: GOMEMLIMIT
    value: "460MiB"`,
      explanation: "The kernel counts more than the Go runtime's memory (cgo, page cache for files you read, etc.), and the limit is soft. With no headroom, the process is OOM-killed (exit 137) before the GC reacts. Leave roughly 5–10%.",
    },
    {
      title: 'Hard-coding GOMAXPROCS (or keeping an old go.mod) and losing container awareness',
      wrong: `// main.go
runtime.GOMAXPROCS(runtime.NumCPU())

// go.mod
go 1.24`,
      right: `// main.go: no call; let the runtime choose

// go.mod
go 1.27`,
      explanation: "`runtime.NumCPU()` reports the host's CPUs available by affinity, not the cgroup quota, and any explicit `GOMAXPROCS` call disables automatic updates. Separately, the container-aware default is tied to the `go` version in the main module's `go.mod`. Older services often imported `go.uber.org/automaxprocs` for this; on Go 1.25+ with an up-to-date `go` line you can usually remove it.",
    },
    {
      title: 'Not handling SIGTERM at all',
      wrong: `func main() {
	log.Fatal(http.ListenAndServe(":8080", mux))
}`,
      right: `ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
defer stop()
// start srv in a goroutine, then:
<-ctx.Done()
srv.Shutdown(shutdownCtx)`,
      explanation: "Without a handler, `SIGTERM` terminates the process at once (exit code 143), dropping in-flight requests and skipping deferred cleanup such as flushing telemetry. Handle it and call `Shutdown`.",
    },
  ],
  bestPractices: [
    "Keep the `go` line in `go.mod` current so the container-aware GOMAXPROCS default (1.25+) applies, and don't override GOMAXPROCS without a measured reason.",
    "Set `GOMEMLIMIT` to about 90–95% of the container memory limit, via env or `debug.SetMemoryLimit` at startup.",
    "Log GOMAXPROCS and the memory limit at startup so you can see what the runtime decided.",
    "Use exec-form `ENTRYPOINT`, handle `SIGTERM` with `signal.NotifyContext`, and drain with `http.Server.Shutdown` within the grace period.",
    "Watch throttling (`nr_throttled`) and OOMKilled restarts; they're the signs that runtime settings and container limits disagree.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A Go 1.27 service (with `go 1.27` in go.mod) runs on a 32-core node with `limits.cpu: "1500m"`. What is the default GOMAXPROCS?',
      options: ['1', '2', '32', '1.5, rounded down to 1'],
      answer: 1,
      explanation: "The limit is 1.5 CPUs. The runtime rounds fractions up (2) and raises anything below 2 to 2, then takes the minimum with the 32 available CPUs: 2.",
    },
    {
      kind: 'mcq',
      prompt: 'The same service sets only `requests.cpu: "2"` and no CPU limit. What is the default GOMAXPROCS?',
      options: ['2, from the request', '32, the CPUs available on the node', '1', 'It depends on GOGC'],
      answer: 1,
      explanation: "The runtime reads the cgroup CPU **limit** (quota). Requests set scheduling weight (`cpu.weight`), not a quota, so without a limit the default is the CPU count from affinity.",
    },
    {
      kind: 'predict',
      prompt: 'What does this program print?',
      code: `package main

import (
	"fmt"
	"runtime/debug"
)

func main() {
	prev := debug.SetMemoryLimit(400 << 20)
	_ = prev
	fmt.Println(debug.SetMemoryLimit(-1) >> 20)
	debug.SetMemoryLimit(1 << 30)
	fmt.Println(debug.SetMemoryLimit(-1) >> 20)
}`,
      answer: `400
1024`,
      explanation: "`SetMemoryLimit` returns the previous limit, and a negative argument only reads. Shifting right by 20 converts bytes to MiB: 400 MiB, then 1 GiB = 1024 MiB.",
    },
    {
      kind: 'findbug',
      prompt: 'Every rolling update of this service produces a burst of 502s, and pods always take the full 30 s grace period to stop. Click the line responsible.',
      code: `# syntax=docker/dockerfile:1
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api

FROM alpine:3.23
COPY --from=build /out/api /usr/local/bin/api
USER 65532:65532
CMD api -addr :8080`,
      bugLines: [10],
      explanation: "Shell-form `CMD` makes `/bin/sh` PID 1 (Alpine has a shell), and it doesn't forward `SIGTERM`. The Go process never starts its graceful shutdown and is killed after 30 s. Use `CMD [\"api\", \"-addr\", \":8080\"]`.",
    },
  ],
  exercises: [
    {
      id: 'l7-container-runtime-tuning-ex1',
      title: 'Reproduce the GOMAXPROCS rule',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `defaultProcs(ncpu int, cpuMax string) int`, mirroring how Go 1.25+ picks the default GOMAXPROCS on Linux. `cpuMax` is the content of cgroup v2's `cpu.max` file: `\"<quota> <period>\"` (microseconds) or `\"max <period>\"`, possibly with a trailing newline.",
        "- No limit (`max`), empty or unparseable content: return `ncpu`.\n- Otherwise compute `quota / period`, round **up**, raise it to at least 2, and return the smaller of that and `ncpu`.",
      ),
      starter: `package main

import "fmt"

// defaultProcs mirrors the Go 1.25+ default GOMAXPROCS on Linux.
// ncpu is the number of logical CPUs the process may use; cpuMax is the
// content of the cgroup v2 cpu.max file: "<quota> <period>" or "max <period>".
func defaultProcs(ncpu int, cpuMax string) int {
	// TODO: parse cpuMax, compute ceil(quota/period), raise it to at least 2,
	// and return the smaller of that and ncpu. "max" means no limit.
	return ncpu
}

func main() {
	fmt.Println(defaultProcs(64, "max 100000"))
	fmt.Println(defaultProcs(64, "150000 100000"))
	fmt.Println(defaultProcs(64, "50000 100000"))
	fmt.Println(defaultProcs(4, "800000 100000"))
	fmt.Println(defaultProcs(1, "200000 100000"))
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// defaultProcs mirrors the Go 1.25+ default GOMAXPROCS on Linux.
// ncpu is the number of logical CPUs the process may use; cpuMax is the
// content of the cgroup v2 cpu.max file: "<quota> <period>" or "max <period>".
func defaultProcs(ncpu int, cpuMax string) int {
	fields := strings.Fields(cpuMax)
	if len(fields) != 2 || fields[0] == "max" {
		return ncpu
	}
	quota, err1 := strconv.ParseFloat(fields[0], 64)
	period, err2 := strconv.ParseFloat(fields[1], 64)
	if err1 != nil || err2 != nil || quota <= 0 || period <= 0 {
		return ncpu
	}
	limit := max(math.Ceil(quota/period), 2)
	return min(ncpu, int(limit))
}

func main() {
	fmt.Println(defaultProcs(64, "max 100000"))
	fmt.Println(defaultProcs(64, "150000 100000"))
	fmt.Println(defaultProcs(64, "50000 100000"))
	fmt.Println(defaultProcs(4, "800000 100000"))
	fmt.Println(defaultProcs(1, "200000 100000"))
}`,
      hints: [
        "`strings.Fields` splits on any whitespace and drops the trailing newline. Expect exactly two fields.",
        "Parse both fields with `strconv.ParseFloat(s, 64)` and use `math.Ceil(quota / period)`.",
        "The built-ins `max` and `min` (Go 1.21) keep it short: `min(ncpu, int(max(math.Ceil(q/p), 2)))`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestDefaultProcs(t *testing.T) {
	tests := []struct {
		ncpu   int
		cpuMax string
		want   int
	}{
		{64, "max 100000\\n", 64},   // no CPU limit
		{64, "400000 100000\\n", 4}, // limit of exactly 4 CPUs
		{64, "250000 100000", 3},   // 2.5 CPUs rounds up
		{64, "150000 100000", 2},   // 1.5 rounds up to 2
		{64, "50000 100000", 2},    // below 2 is raised to 2
		{64, "100000 100000", 2},   // 1 CPU is raised to 2
		{4, "800000 100000", 4},    // limit above the CPU count
		{1, "200000 100000", 1},    // never more than ncpu
		{16, "350000 50000", 7},    // other periods work too
		{8, "", 8},                 // no cgroup file content
		{8, "garbage", 8},          // unparseable: ignore the limit
	}
	for _, tt := range tests {
		if got := defaultProcs(tt.ncpu, tt.cpuMax); got != tt.want {
			t.Errorf("defaultProcs(%d, %q) = %d, want %d", tt.ncpu, tt.cpuMax, got, tt.want)
		}
	}
}` },
      expectedOutputDescription: '`TestDefaultProcs` passes for all eleven cases.',
    },
  ],
  summary: [
    'Since Go 1.25, the default GOMAXPROCS on Linux is min(available CPUs, max(2, ceil(CPU limit))) and updates if the limit changes.',
    'It uses CPU limits, not requests; an explicit GOMAXPROCS or an old go line in go.mod disables the container-aware default.',
    'GOMEMLIMIT is a soft limit the GC respects; set it to about 90–95% of the container memory limit.',
    'Throttling and OOMKilled (exit 137) are the symptoms of runtime settings that ignore container limits.',
    'Use exec-form ENTRYPOINT and handle SIGTERM so the process can drain before SIGKILL.',
  ],
  furtherReading: [
    { title: 'Go blog: Container-aware GOMAXPROCS', url: 'https://go.dev/blog/container-aware-gomaxprocs', kind: 'blog' },
    { title: 'A Guide to the Go Garbage Collector: Memory limit', url: 'https://go.dev/doc/gc-guide#Memory_limit', kind: 'official' },
    { title: 'Package runtime/debug: SetMemoryLimit', url: 'https://pkg.go.dev/runtime/debug#SetMemoryLimit', kind: 'package' },
    { title: 'Go, Backwards Compatibility, and GODEBUG', url: 'https://go.dev/doc/godebug', kind: 'official' },
    { title: 'Kubernetes: Resource management for pods and containers', url: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/', kind: 'official' },
  ],
  glossary: ['gomaxprocs', 'gomemlimit', 'scheduler', 'graceful-shutdown', 'godebug', 'sd-cgroup', 'sd-pid-1'],
  thinking: {
    model:
      'Inside a container the Go runtime has two budgets it may not see: a CPU quota and a memory limit. Throttling and OOM kills are what you get when the runtime plans for the whole node while the kernel enforces the cgroup. The job is to make the runtime\'s idea of its budget match the container\'s.',
    questions: [
      'What CPU limit and memory limit does the container have, and does the runtime know about them?',
      'Is `GOMAXPROCS` the container-aware default, or overridden by an env var or an old `go` line in `go.mod`?',
      'Is `GOMEMLIMIT` set, with headroom for stacks and other non-heap memory?',
      'Does SIGTERM reach the Go process, or does a shell at PID 1 swallow it?',
      'Is the symptom throttling (CPU), exit code 137 (memory or a late SIGKILL), or a hard stop at the end of the grace period?',
    ],
    approach: [
      'Read the limits from the pod spec and the runtime\'s settings from the environment or `runtime/metrics`.',
      'Check the `go` line in `go.mod`, `GOMAXPROCS` and `GODEBUG` for anything that disables the default.',
      'Set `GOMEMLIMIT` to roughly 90–95% of the memory limit and watch the heap goal against it.',
      'Use an exec-form `ENTRYPOINT` and handle SIGTERM with `signal.NotifyContext`.',
      'Confirm under load: throttled periods near zero, no OOMKilled, clean exits during rollouts.',
    ],
    rulesOfThumb: [
      'On Go 1.25+ leave `GOMAXPROCS` alone; set it only for a measured reason.',
      '`GOMEMLIMIT` below the container limit, never equal to it; the gap is for non-heap memory.',
      'Exit code 137 means SIGKILL: an OOM kill or a grace period that ran out. `kubectl describe pod` tells you which.',
      'With a CPU request but no limit there is no throttling, and `GOMAXPROCS` follows the CPUs the process can use on the node.',
    ],
    misconceptions: [
      {
        myth: 'Go reads the container memory limit and sizes the GC to fit.',
        reality: 'It does not. Without `GOMEMLIMIT` the GC paces by `GOGC` alone, and the heap can grow past the limit until the kernel kills the process.',
      },
      {
        myth: '`GOMAXPROCS` follows the CPU request.',
        reality: 'The container-aware default uses the CPU limit (the cgroup quota), not the request.',
      },
    ],
    models: ['first-principles-physics', 'measure-before-optimizing'],
  },
}
