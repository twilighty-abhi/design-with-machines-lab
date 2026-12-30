import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

export const lesson: Lesson = {
  id: 'l6-pprof-tool',
  moduleId: 'l6-m11-pprof',
  title: 'Driving go tool pprof',
  minutes: 16,
  glossary: ['pprof', 'pprof-flat-cum', 'heap-profile'],
  objectives: [
    'Use pprof\'s text reports (top, list, peek, traces) and the web UI (graph, flame graph, source)',
    'Narrow a profile with -focus, -ignore and -sample_index',
    'Find what grew between two snapshots with -base, and compare runs with -diff_base',
    'Create a custom profile with runtime/pprof.NewProfile to track your own resources',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "Every Go profile (CPU, heap, allocs, block, mutex, goroutine, goroutineleak, and your own) is the same kind of data: **stack traces with numbers attached**. `go tool pprof` is one tool for all of them. Once you know its handful of reports and filters, you can answer \"where is the time/memory/waiting?\" for any profile type.",
    "The previous lessons used `-top` and `-list`. This one covers the rest of the everyday toolkit: drilling into callers and callees with `peek`, the web UI's flame graph, filtering, and the most underused feature, **diffing two profiles** to see exactly what changed.",
  ),
  analogy: md(
    "A profile is a spreadsheet of call stacks and costs, and pprof is the pivot-table tool. `top` sorts the rows, `list` zooms into one function's source, `peek` shows who calls whom, `-focus` filters rows, and `-base` subtracts last week's spreadsheet from this week's so only the changes remain.",
  ),
  internals: md(
    "### Invoking pprof",
    fence(`go tool pprof [flags] [binary] <profile file or URL>
go tool pprof cpu.out                     # interactive shell
go tool pprof -top cpu.out                # one report, then exit
go tool pprof -http=localhost:8080 cpu.out  # web UI
go tool pprof http://localhost:6060/debug/pprof/heap   # fetch from a live service`, 'text'),
    "Profiles written by Go 1.x programs embed symbol information, so the binary argument is optional; pass it (or keep `go test`'s `pkg.test`) when you want `list` and `disasm` to find source and instructions. Profiles and the pprof tool are toolchain features, not language guarantees; the `.pb.gz` format is documented in the [pprof repository](https://github.com/google/pprof/blob/main/doc/README.md).",
    "### The reports",
    "- `top` / `-top`: functions sorted by flat (add `-cum` to sort by cumulative).\n- `list <regexp>` / `-list`: annotated source, cost per line.\n- `peek <regexp>` / `-peek`: for each matching function, its callers above and callees below with their share.\n- `traces` / `-traces`: every sample stack, raw; useful for goroutine and leak profiles.\n- `disasm <regexp>`: annotated assembly, when a single line is not precise enough.\n- `web` / `-http`: the browser UI with **Top**, **Graph**, **Flame Graph**, **Peek**, **Source** and **Disassemble** views. `-http` binds to localhost when given only a port.",
    "`peek` on the CPU profile from the profiling lesson answers \"who calls MustCompile?\" directly (recorded):",
    fence(`$ go tool pprof -peek 'regexp.MustCompile$' cpu.out
      flat  flat%   sum%        cum   cum%   calls calls% + context
----------------------------------------------------------+-------------
                                             1.17s   100% |   example.com/wordfreq.clean
         0     0%     0%      1.17s 52.94%                | regexp.MustCompile
                                             1.17s   100% |   regexp.Compile (inline)`, 'text'),
    "### Filters and sample types",
    "- `-focus=regexp`: keep only samples whose stack passes through a matching function. `-ignore=regexp` drops them. `-show`/`-hide` filter which frames are displayed.\n- `-sample_index=NAME`: pick the value for profiles with several (`inuse_space`, `alloc_objects` for heap; `contentions` or `delay` for block and mutex). Shortcuts like `-alloc_objects` exist.\n- `-nodecount=N`, `-cum`, `-unit=ms` tune the output.",
    "### Diffing: -base and -diff_base",
    "A program keeps per-session history that is never trimmed. Two heap snapshots were taken, before and after 200 rounds of traffic (`MemProfileRate = 1`, `runtime.GC()` before each). Subtracting the first from the second, recorded:",
    fence(`$ go tool pprof -top -base heap1.out sessions heap2.out
Type: inuse_space
Showing nodes accounting for 5.83MB, 72.34% of 8.06MB total
      flat  flat%   sum%        cum   cum%
    4.64MB 57.57% 57.57%     4.64MB 57.57%  main.visit (inline)
    2.29MB 28.41% 85.98%     2.29MB 28.44%  fmt.Sprintf
   -1.10MB 13.64% 72.34%    -1.10MB 13.64%  main.login (inline)
         0     0% 72.34%     5.84MB 72.47%  main.main

$ go tool pprof -list 'main.visit' -base heap1.out sessions heap2.out
    4.64MB     4.64MB (flat, cum) 57.57% of Total
         .          .     22:func visit(id int, page string) {
         .          .     23:	s := sessions[id]
    4.64MB     4.64MB     24:	s.history = append(s.history, page) // never trimmed
         .          .     25:}`, 'text'),
    "The growth is in `visit`'s `append` (the slices themselves) and in the `Sprintf` strings they retain. `login` is **negative**: the initial 64-element backing arrays it allocated were freed when `append` replaced them with bigger ones. Negative entries are normal in diffs; `-drop_negative` hides them.",
    "`-base` subtracts and is meant for two snapshots of the **same process** (heap growth, or cumulative profiles like allocs, block and mutex over a time window). `-diff_base` is for comparing two **different runs**, such as a CPU profile before and after a change: percentages are relative to the base, and the web UI colours improvements and regressions.",
  ),
  deepDive: md(
    "### Interactive shell tips",
    fence(`$ go tool pprof sessions heap2.out
(pprof) sample_index=alloc_space
(pprof) top 10 -cum
(pprof) focus=main\\.visit
(pprof) list visit
(pprof) help`, 'text'),
    "Options set in the shell (`sample_index`, `focus`, `nodecount`) stick for later commands in the session.",
    "### Labels",
    "`pprof.Do(ctx, pprof.Labels(\"route\", \"/checkout\"), func(ctx context.Context) { ... })` attaches labels to CPU samples (and goroutines) created inside. Then `-tagfocus=route=/checkout` filters a production CPU profile down to one endpoint. Since Go 1.27, goroutine labels also appear in traceback headers (disable with `GODEBUG=tracebacklabels=0`), so don't put secrets in them.",
    "### Merging",
    "`go tool pprof -proto a.out b.out > merged.pb.gz` merges profiles of the same type, for example CPU profiles from several replicas, into one.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"runtime/pprof"
	"strings"
)

type Conn struct{ id int }

var openConns = pprof.NewProfile("example.com/app.conns")

func Open(id int) *Conn {
	c := &Conn{id: id}
	openConns.Add(c, 1) // record the caller's stack
	return c
}

func (c *Conn) Close() { openConns.Remove(c) }

func handler(n int) []*Conn {
	var cs []*Conn
	for i := range n {
		cs = append(cs, Open(i))
	}
	return cs
}

func main() {
	for _, p := range pprof.Profiles() {
		fmt.Print(p.Name(), " ")
	}
	fmt.Println()

	a := handler(3)
	b := handler(2)
	for _, c := range a {
		c.Close()
	}
	_ = b // forgot to close these

	fmt.Println("open:", openConns.Count())
	var buf bytes.Buffer
	openConns.WriteTo(&buf, 1)
	first, _, _ := strings.Cut(buf.String(), "\\n")
	fmt.Println(first)
	fmt.Println("blames handler:", strings.Contains(buf.String(), "main.handler"))
}`,
    expectedOutput: `allocs block example.com/app.conns goroutine goroutineleak heap mutex threadcreate
open: 2
example.com/app.conns profile: total 2
blames handler: true`,
  },
  walkthrough: [
    { lines: [12, 12], text: "`pprof.NewProfile` registers a custom profile. The name must be unique in the process (it panics otherwise); a package-qualified name avoids collisions." },
    { lines: [14, 20], text: "`Add(value, skip)` records the current stack against a key; `skip = 1` drops `Open` itself so the stack starts at its caller. `Remove` deletes the entry when the resource is released." },
    { lines: [31, 34], text: "`pprof.Profiles()` lists every profile sorted by name: the seven built-in ones (including Go 1.27's `goroutineleak`) and the custom one." },
    { lines: [36, 41], text: "Five connections are opened from `handler`, three are closed. The other two are a resource leak." },
    { lines: [43, 48], text: "`WriteTo(w, 1)` writes the legacy text format: a header with the total, then each stack with its count. The program prints only the header and a check, because the stack lines contain addresses that differ between builds. With `net/http/pprof` installed, the same profile is served at `/debug/pprof/example.com/app.conns` and works with `go tool pprof`." },
  ],
  mistakes: [
    {
      title: 'Using -diff_base for two snapshots of one process',
      wrong: `go tool pprof -diff_base heap1.out heap2.out   # leak hunt`,
      right: `go tool pprof -base heap1.out heap2.out`,
      explanation: "Both subtract, but `-diff_base` computes percentages relative to the base profile, which is meant for comparing two separate runs. For \"what grew in this process\", `-base` gives totals that read as the growth itself. Either way, the two profiles must be the same type.",
    },
    {
      title: 'Exposing the web UI on all interfaces',
      wrong: `go tool pprof -http=0.0.0.0:8080 prod-heap.pb.gz`,
      right: `go tool pprof -http=localhost:8080 prod-heap.pb.gz`,
      explanation: "Profiles contain function names, file paths and label values from production. Give `-http` only a port or `localhost:port` (both bind to localhost) and reach it over an SSH tunnel if needed.",
    },
    {
      title: 'Registering the same custom profile name twice',
      wrong: `func NewPool() *Pool {
	return &Pool{prof: pprof.NewProfile("pool.conns")}
}`,
      right: `var poolConns = pprof.NewProfile("example.com/pool.conns")`,
      explanation: "`NewProfile` panics with `pprof: NewProfile name already in use: pool.conns` on the second call. Create custom profiles once, at package level.",
    },
  ],
  bestPractices: [
    "Learn four reports well: `top -cum`, `list`, `peek` and the flame graph.",
    "Diff before and after: `-base` for growth within one process, `-diff_base` for comparing two runs.",
    "Use `-focus` and `-sample_index` rather than scrolling through irrelevant frames.",
    "Attach `pprof` labels to separate costs by endpoint or tenant, and keep them free of secrets.",
    "Track long-lived resources you own (connections, leases) with a custom profile so leaks show up with stack traces.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You took heap profiles at 09:00 and 11:00 from the same server and memory went up 2 GB. Which command shows what grew?',
      options: [
        '`go tool pprof -top heap-1100.pb.gz`',
        '`go tool pprof -top -base heap-0900.pb.gz heap-1100.pb.gz`',
        '`go tool pprof -top -alloc_space heap-1100.pb.gz`',
        '`go tool pprof -merge heap-0900.pb.gz heap-1100.pb.gz`',
      ],
      answer: 1,
      explanation: "`-base` subtracts the earlier snapshot, leaving only the change. The 11:00 profile alone shows everything that's big, not what grew.",
    },
    {
      kind: 'mcq',
      prompt: 'Which pprof report answers "which functions call `json.Marshal`, and how much of its cost comes from each?"',
      options: ['`top`', '`list json.Marshal`', '`peek json.Marshal`', '`traces`'],
      answer: 2,
      explanation: "`peek` prints the callers above and callees below each matching function with their share of its cost. `list` shows source lines inside the function.",
    },
    {
      kind: 'mcq',
      prompt: 'In a `-base` diff, `main.login` shows `-1.10MB`. What does that mean?',
      options: [
        'pprof failed to symbolize login',
        'Memory attributed to login\'s allocation sites shrank between the snapshots: objects it allocated were freed',
        'login has a memory leak of 1.10 MB',
        'login allocated 1.10 MB on the stack',
      ],
      answer: 1,
      explanation: "A diff subtracts the base, so a negative value means less live memory from those sites in the second snapshot, here because `append` replaced the original backing arrays.",
    },
    {
      kind: 'findbug',
      prompt: 'This leak tracker panics the second time a `Pool` is created. Click the line that causes it.',
      code: `type Pool struct {
	prof *pprof.Profile
}

func NewPool() *Pool {
	p := &Pool{}
	p.prof = pprof.NewProfile("example.com/pool.conns")
	return p
}`,
      bugLines: [7],
      explanation: "Profile names are process-global and `NewProfile` panics if the name is already registered. Declare the profile once in a package-level `var`.",
    },
  ],
  exercises: [
    {
      id: 'l6-pprof-tool-ex1',
      title: 'Track open leases with a custom profile',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "A lock service hands out `*Lease` values that callers must `Release`. Some callers forget. Make leaks visible in pprof:",
        "- record each lease in the `leases` profile when `Acquire` creates it, with the stack of `Acquire`'s caller;\n- remove it in `Release`; releasing twice must be harmless.",
        "The test checks `leases.Count()` after a mix of acquires and releases, and that the profile text blames the caller.",
      ),
      starter: `package main

import (
	"fmt"
	"runtime/pprof"
)

type Lease struct{ key string }

var leases = pprof.NewProfile("example.com/locks.leases")

func Acquire(key string) *Lease {
	l := &Lease{key: key}
	// TODO: record l in the leases profile
	return l
}

func (l *Lease) Release() {
	// TODO: remove l from the leases profile
}

func main() {
	a := Acquire("a")
	Acquire("b")
	a.Release()
	fmt.Println("open leases:", leases.Count())
}`,
      solution: `package main

import (
	"fmt"
	"runtime/pprof"
)

type Lease struct{ key string }

var leases = pprof.NewProfile("example.com/locks.leases")

func Acquire(key string) *Lease {
	l := &Lease{key: key}
	leases.Add(l, 1)
	return l
}

func (l *Lease) Release() {
	leases.Remove(l)
}

func main() {
	a := Acquire("a")
	Acquire("b")
	a.Release()
	fmt.Println("open leases:", leases.Count())
}`,
      hints: [
        "`*pprof.Profile` has `Add(value any, skip int)` and `Remove(value any)`.",
        "Use the lease pointer itself as the key; `skip = 1` starts the recorded stack at `Acquire`'s caller.",
        "`Remove` of a value that isn't in the profile is a no-op, so double release is already safe.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"bytes"
	"strings"
	"testing"
)

func leakyCaller() *Lease { return Acquire("x") }

func TestLeases(t *testing.T) {
	base := leases.Count()
	a := Acquire("a")
	b := leakyCaller()
	c := Acquire("c")
	if got := leases.Count() - base; got != 3 {
		t.Fatalf("after 3 acquires, Count grew by %d, want 3", got)
	}
	a.Release()
	c.Release()
	c.Release()
	if got := leases.Count() - base; got != 1 {
		t.Fatalf("after releasing 2 (one twice), Count grew by %d, want 1", got)
	}
	var buf bytes.Buffer
	if err := leases.WriteTo(&buf, 1); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "leakyCaller") {
		t.Fatalf("profile does not mention the leaking caller:\\n%s", buf.String())
	}
	b.Release()
}`,
      },
      expectedOutputDescription: '`TestLeases` passes.',
    },
  ],
  summary: [
    'All Go profiles are stacks with values; go tool pprof reads them all.',
    'Core reports: top (-cum), list, peek, traces, disasm, and the -http web UI with a flame graph.',
    'Filter with -focus/-ignore and pick values with -sample_index.',
    '-base subtracts snapshots of one process (growth); -diff_base compares separate runs.',
    'pprof.NewProfile tracks your own resources with stack traces, served alongside the built-in profiles.',
  ],
  furtherReading: [
    { title: 'pprof documentation', url: 'https://github.com/google/pprof/blob/main/doc/README.md', kind: 'repo' },
    { title: 'Package runtime/pprof', url: 'https://pkg.go.dev/runtime/pprof', kind: 'package' },
    { title: 'Go Diagnostics', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
    { title: 'Go blog: Profiling Go Programs', url: 'https://go.dev/blog/pprof', kind: 'blog' },
  ],
  thinking: {
    model: 'pprof is a query tool over a set of weighted stack samples. Every view (top, list, graph, flame graph) is the same data sliced differently, and focus, ignore, sample index and base are the WHERE clauses that make the answer readable.',
    questions: [
      'What does a sample\'s value mean in this profile (CPU time, bytes, objects, contention)?',
      'Which sample index am I looking at, and is it the one for my question?',
      'Is noise from unrelated code (runtime, logging, startup) hiding the part I care about?',
      'Am I looking for what grew over time (-base) or what changed between two builds (-diff_base)?',
    ],
    approach: [
      'Open the profile and start with top to see the shape, then the flame graph to see whole call paths.',
      'Narrow with -focus on the request handler or package in question and -ignore for known noise.',
      'Use list and peek to see the lines and callers around a hot spot.',
      'For growth, subtract an earlier snapshot of the same process with -base; for regressions, compare two runs with -diff_base.',
    ],
    rulesOfThumb: [
      'Wide flame graph boxes matter; tall narrow towers usually do not.',
      'Serve the web UI on localhost only; profiles reveal function names and sometimes data shapes.',
      'A custom profile (pprof.NewProfile) is the cheapest way to answer "who is holding this resource?" for your own resource types.',
    ],
    misconceptions: [
      { myth: '-base and -diff_base do the same thing.', reality: '-base subtracts an earlier snapshot to show growth in one process; -diff_base compares two separate runs and shows both increases and decreases.' },
    ],
    models: ['find-the-bottleneck', 'measure-before-optimizing'],
  },
}
