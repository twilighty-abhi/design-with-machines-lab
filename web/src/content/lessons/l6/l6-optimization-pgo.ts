import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import "fmt"

// Edge is a caller→callee call site with its weight (samples) in a CPU profile.
type Edge struct {
	Site   string
	Weight int64
}

// HotEdges returns the call sites that make up the top cdf percent of
// total weight, hottest first (ties broken by Site). The edge that
// crosses the threshold is included.
func HotEdges(edges []Edge, cdf float64) []string {
	// TODO
	return nil
}

func main() {
	edges := []Edge{
		{"Render→Encode", 700},
		{"main→Render", 5},
		{"Encode→WriteString", 200},
		{"Render→WriteByte", 95},
	}
	fmt.Println(HotEdges(edges, 90))
}`

const exSolution = `package main

import (
	"cmp"
	"fmt"
	"slices"
)

// Edge is a caller→callee call site with its weight (samples) in a CPU profile.
type Edge struct {
	Site   string
	Weight int64
}

// HotEdges returns the call sites that make up the top cdf percent of
// total weight, hottest first (ties broken by Site). The edge that
// crosses the threshold is included.
func HotEdges(edges []Edge, cdf float64) []string {
	sorted := slices.Clone(edges)
	slices.SortFunc(sorted, func(a, b Edge) int {
		if c := cmp.Compare(b.Weight, a.Weight); c != 0 {
			return c
		}
		return cmp.Compare(a.Site, b.Site)
	})
	var total int64
	for _, e := range sorted {
		total += e.Weight
	}
	var hot []string
	var cum int64
	for _, e := range sorted {
		cum += e.Weight
		hot = append(hot, e.Site)
		if float64(cum)*100/float64(total) > cdf {
			break
		}
	}
	return hot
}

func main() {
	edges := []Edge{
		{"Render→Encode", 700},
		{"main→Render", 5},
		{"Encode→WriteString", 200},
		{"Render→WriteByte", 95},
	}
	fmt.Println(HotEdges(edges, 90))
}`

export const lesson: Lesson = {
  id: 'l6-optimization-pgo',
  moduleId: 'l6-m13-optimization',
  title: 'Profile-guided optimization',
  minutes: 14,
  glossary: ['pgo', 'devirtualization', 'inlining', 'pprof'],
  objectives: [
    'Explain what profile-guided optimization feeds to the compiler and what it changes',
    'Enable PGO with default.pgo (automatic since Go 1.21) or -pgo=path',
    'Read the compiler\'s PGO decisions: hot-call inlining and interface devirtualization',
    'Run a sustainable PGO workflow: representative profiles, merging, and source/iterative stability',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "The compiler makes many decisions blind: is this call worth inlining? Is this interface call usually to the same concrete type? Without data it uses fixed heuristics, such as \"inline only functions cheaper than 80 units\". **Profile-guided optimization (PGO)** gives it data: a CPU profile from production showing which call sites are actually hot.",
    "In Go, PGO is deliberately low-ceremony. Save a production CPU profile as `default.pgo` in the main package's directory and commit it; `go build` picks it up automatically (`-pgo=auto` is the default since Go 1.21). The Go team reports typical improvements of **2–14%** on representative programs (as of Go 1.22) for zero code changes, at the cost of somewhat longer builds and slightly larger binaries.",
  ),
  analogy: md(
    "A city plans roads with general rules: every neighbourhood gets similar streets. Then it gets a year of traffic data and widens the few roads that carry most of the cars, and adds a direct ramp where almost everyone takes the same exit. Unused roads stay as they are. PGO is the traffic data; inlining and devirtualization are the widened roads and ramps.",
  ),
  internals: md(
    "### What PGO changes (gc compiler, Go 1.21+)",
    "- **Hot-call inlining.** The compiler builds a weighted call graph from the profile. Call sites making up the top 99% of edge weight (a compiler constant, adjustable with a debug flag) are hot, and functions called from them may be inlined with a budget of up to 2000 instead of the normal 80.\n- **Devirtualization.** If the profile shows an interface (or function value) call site almost always reaching one concrete method, the compiler inserts a type check: if it's that type, call the method directly (now inlinable); otherwise fall back to the dynamic call. Behavior is unchanged either way.\n- PGO influences only optimization decisions. It never changes program semantics, and a stale or unrelated profile just means less benefit.",
    "### A recorded example",
    "A small `Render` function calls `Encode` through an `Encoder` interface for every field; in the benchmark the dynamic type is always `htmlEscaper`. A CPU profile of the benchmark was saved as `default.pgo`. Recorded inlining decisions with `-gcflags=-m=2`, without and with the profile:",
    fence(`$ go build -gcflags=-m=2 . 2>&1 | grep 'cannot inline'
./render.go:11:6: cannot inline htmlEscaper.Encode: function too complex: cost 241 exceeds budget 80
./render.go:31:6: cannot inline Render: function too complex: cost 119 exceeds budget 80

$ go build -pgo=default.pgo -gcflags=-m . 2>&1 | grep -v 'escape\\|leaking' | head -5
# example.com/render
./render.go:34:13: PGO devirtualizing interface call enc.Encode to htmlEscaper.Encode
./render.go:11:6: can inline htmlEscaper.Encode
./render.go:31:6: can inline Render
./render.go:34:13: inlining call to htmlEscaper.Encode`, 'text'),
    "The profile turned an indirect call to a 241-cost method into a guarded direct call, then inlined it into the loop. These compiler messages are deterministic and are the most reliable way to see what PGO did. The **timing** effect on this micro-benchmark could not be measured on the shared course machine: ten interleaved runs each gave `± 111%` and `± 64%` intervals and benchstat reported `~ (p=0.796)`. Measure PGO wins on a quiet machine or, better, with production metrics.",
    "### Workflow",
    "1. Build and ship without PGO (or with the previous profile).\n2. Collect CPU profiles from production, e.g. `/debug/pprof/profile?seconds=30` from several instances.\n3. Merge them: `go tool pprof -proto a.pprof b.pprof > merged.pprof`.\n4. Save as `cmd/server/default.pgo`, commit, rebuild.\n5. Repeat periodically.",
    "The PGO docs describe two properties that make this loop safe. **Source stability**: profiles from older code still apply after edits, with gracefully decreasing benefit for changed functions. **Iterative stability**: building with a profile collected from a PGO-built binary doesn't oscillate between fast and slow builds. So you don't need a separate non-PGO canary build to profile.",
  ),
  deepDive: md(
    "### Flags",
    fence(`go build                       # -pgo=auto: uses ./default.pgo of each main package if present
go build -pgo=off              # disable
go build -pgo=/path/prof.pprof # explicit profile (applies to all main packages)
go test -pgo=default.pgo ./... # tests of library packages need an explicit path`, 'text'),
    "`-pgo=auto` looks for `default.pgo` only in **main** package directories, and applies it to the whole build of that binary, including dependencies.",
    "### Which profile?",
    "Use a CPU profile that represents real production load. A profile from a benchmark of one function steers optimization toward that function only, and a profile from an unusual traffic day toward that day. If one binary serves several workloads, merge per-workload profiles weighted by their share of the fleet.",
    "### Costs",
    "PGO builds take longer (the profile is processed for every package), and extra inlining makes binaries slightly larger. Benefits concentrate in CPU-bound code with many small hot calls and interface dispatch; I/O-bound services may see little change.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

type Encoder interface {
	Encode(b *strings.Builder, s string)
}

type htmlEscaper struct{}

func (htmlEscaper) Encode(b *strings.Builder, s string) {
	for i := 0; i < len(s); i++ {
		switch c := s[i]; c {
		case '<':
			b.WriteString("&lt;")
		case '>':
			b.WriteString("&gt;")
		case '&':
			b.WriteString("&amp;")
		default:
			b.WriteByte(c)
		}
	}
}

type upper struct{}

func (upper) Encode(b *strings.Builder, s string) { b.WriteString(strings.ToUpper(s)) }

// render is what you write: one dynamic call per field.
func render(enc Encoder, fields []string) string {
	var b strings.Builder
	for _, f := range fields {
		enc.Encode(&b, f)
		b.WriteByte(',')
	}
	return b.String()
}

// renderPGO is roughly what PGO generates when the profile says the
// dynamic type is almost always htmlEscaper: a cheap type check guarding
// a direct (and therefore inlinable) call, with the dynamic call as fallback.
func renderPGO(enc Encoder, fields []string) string {
	var b strings.Builder
	for _, f := range fields {
		if h, ok := enc.(htmlEscaper); ok {
			h.Encode(&b, f) // direct call: can be inlined
		} else {
			enc.Encode(&b, f) // fallback keeps behavior identical
		}
		b.WriteByte(',')
	}
	return b.String()
}

func main() {
	fields := []string{"<b>", "Tom & Jerry", "plain"}
	for _, enc := range []Encoder{htmlEscaper{}, upper{}} {
		a, b := render(enc, fields), renderPGO(enc, fields)
		fmt.Printf("%T: %s same=%v\\n", enc, a, a == b)
	}
}`,
    expectedOutput: `main.htmlEscaper: &lt;b&gt;,Tom &amp; Jerry,plain, same=true
main.upper: <B>,TOM & JERRY,PLAIN, same=true`,
  },
  walkthrough: [
    { lines: [8, 31], text: "An interface with two implementations. In production, the profile says `htmlEscaper` handles nearly every call." },
    { lines: [33, 41], text: "`render` is the code you write. `enc.Encode` is an indirect call through the interface's method table, which the compiler normally can't inline." },
    { lines: [43, 57], text: "`renderPGO` shows, in Go source, the shape of the code PGO generates: a type check for the hot type, a direct call that can now be inlined, and the original dynamic call as a fallback. You never write this yourself; the compiler does it from the profile." },
    { lines: [59, 65], text: "Both versions produce identical output for the hot type *and* for a different type, which is the guarantee PGO keeps: it changes speed, never behavior." },
  ],
  mistakes: [
    {
      title: 'Using a micro-benchmark profile for a production binary',
      wrong: `go test -bench=BenchmarkParse -cpuprofile cmd/server/default.pgo ./parser`,
      right: `curl -o cpu.pprof 'http://prod-host:6060/debug/pprof/profile?seconds=30'
cp cpu.pprof cmd/server/default.pgo`,
      explanation: "A benchmark profile tells the compiler that one function is all that matters, so it spends its inlining budget there. Use profiles that represent the real workload of the binary.",
    },
    {
      title: 'Putting default.pgo in a library package',
      wrong: `mylib/default.pgo   # not picked up`,
      right: `cmd/server/default.pgo   # next to the main package`,
      explanation: "With `-pgo=auto`, the go command only looks for `default.pgo` in the directories of main packages. The profile then applies to the whole binary, libraries included.",
    },
    {
      title: 'Expecting PGO to fix an algorithmic problem',
      explanation: "PGO tunes inlining and call dispatch: single-digit to low-double-digit percentages. An O(n²) loop, a regexp compiled per call or a lock held across I/O is still there after PGO. Profile and fix those first; PGO is the last, free step.",
    },
  ],
  bestPractices: [
    "Commit a representative production CPU profile as `default.pgo` next to each main package.",
    "Merge profiles from several instances (`go tool pprof -proto`) and refresh them periodically.",
    "Check PGO's decisions with `-gcflags=-m` (look for `PGO devirtualizing` and new `can inline` lines).",
    "Judge the benefit with production metrics or a quiet-machine benchstat, not a single run.",
    "Treat PGO as a final, free percentage; algorithmic and allocation fixes come first.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You add `cmd/api/default.pgo` and run `go build ./cmd/api` with Go 1.27. What happens?',
      options: [
        'Nothing unless you pass -pgo=default.pgo',
        'The build uses the profile automatically (-pgo=auto is the default)',
        'The build fails because PGO needs GOEXPERIMENT=pgo',
        'Only the main package is optimized; dependencies ignore the profile',
      ],
      answer: 1,
      explanation: "Since Go 1.21, `-pgo=auto` is the default and picks up `default.pgo` in the main package directory, applying it to the whole binary.",
    },
    {
      kind: 'mcq',
      prompt: 'What does PGO devirtualization do to `enc.Encode(x)` when the profile shows `enc` is almost always `htmlEscaper`?',
      options: [
        'Replaces the interface call with a direct call to htmlEscaper.Encode unconditionally',
        'Adds a type check: direct (inlinable) call if it is htmlEscaper, the normal dynamic call otherwise',
        'Removes the other implementations of Encoder from the binary',
        'Converts Encoder into a generic type parameter',
      ],
      answer: 1,
      explanation: "The guarded direct call keeps behavior identical for every dynamic type while making the common case cheap and inlinable.",
    },
    {
      kind: 'mcq',
      prompt: 'Your code changed a lot since the profile was collected. What does the PGO design promise?',
      options: [
        'The build fails until you collect a new profile',
        'Behavior may change for edited functions',
        'Source stability: the old profile still applies where it can, with gradually decreasing benefit',
        'The compiler ignores the entire profile',
      ],
      answer: 2,
      explanation: "PGO matches profile samples to functions by name and line offsets, and only guides optimization. Stale profiles reduce benefit, never correctness.",
    },
  ],
  exercises: [
    {
      id: 'l6-optimization-pgo-ex1',
      title: 'Pick the hot call sites like the compiler does',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The gc compiler treats as \"hot\" the call sites that make up the top 99% of total call-edge weight in the profile: it sorts edges by weight, accumulates, and stops **after** the edge that pushes the cumulative share **above** the threshold.",
        "Implement `HotEdges(edges, cdf)` with the same rule for any threshold `cdf` (a percentage): sort by weight descending, ties broken by `Site` ascending; include edges until the cumulative percentage exceeds `cdf`, including the edge that crosses it. If it never exceeds `cdf`, return all edges. Don't modify the caller's slice.",
        "For the edges in `main` (total 1000) and `cdf = 90`: 700 (70%), 900 (90%, not above 90), 995 (above), so three sites.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Sort a copy (`slices.Clone`) with `slices.SortFunc`, comparing weights in reverse, then sites.",
        "Compute the total first, then walk the sorted edges keeping a running sum.",
        "Append the site before checking `float64(cum)*100/float64(total) > cdf`, and break when it is true.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestHotEdges(t *testing.T) {
	edges := []Edge{
		{"Render→Encode", 700},
		{"main→Render", 5},
		{"Encode→WriteString", 200},
		{"Render→WriteByte", 95},
	}
	cases := []struct {
		cdf  float64
		want []string
	}{
		{50, []string{"Render→Encode"}},
		{70, []string{"Render→Encode", "Encode→WriteString"}},
		{89, []string{"Render→Encode", "Encode→WriteString"}},
		{90, []string{"Render→Encode", "Encode→WriteString", "Render→WriteByte"}},
		{99, []string{"Render→Encode", "Encode→WriteString", "Render→WriteByte"}},
		{100, []string{"Render→Encode", "Encode→WriteString", "Render→WriteByte", "main→Render"}},
	}
	for _, c := range cases {
		if got := HotEdges(edges, c.cdf); !slices.Equal(got, c.want) {
			t.Errorf("HotEdges(cdf=%v) = %v, want %v", c.cdf, got, c.want)
		}
	}
	if edges[0].Site != "Render→Encode" || edges[1].Site != "main→Render" {
		t.Error("HotEdges must not reorder the caller's slice")
	}
}

func TestHotEdgesTies(t *testing.T) {
	edges := []Edge{{"b", 10}, {"a", 10}, {"c", 80}}
	if got, want := HotEdges(edges, 85), []string{"c", "a"}; !slices.Equal(got, want) {
		t.Errorf("got %v, want %v (ties broken by Site)", got, want)
	}
}`,
      },
      expectedOutputDescription: '`TestHotEdges` and `TestHotEdgesTies` pass.',
    },
  ],
  summary: [
    'PGO feeds a production CPU profile to the compiler to guide inlining and devirtualization.',
    'default.pgo in the main package directory is used automatically since Go 1.21 (-pgo=auto).',
    'Hot call sites (top 99% of edge weight) get a much larger inlining budget; hot interface calls get a guarded direct call.',
    'PGO never changes behavior; source and iterative stability make a commit-the-profile workflow safe.',
    'Typical gains are a few percent (2–14% reported); verify with -gcflags=-m and real measurements.',
  ],
  furtherReading: [
    { title: 'Profile-guided optimization (user guide)', url: 'https://go.dev/doc/pgo', kind: 'official' },
    { title: 'Go blog: Profile-guided optimization in Go 1.21', url: 'https://go.dev/blog/pgo', kind: 'blog' },
    { title: 'Go Diagnostics: Profiling', url: 'https://go.dev/doc/diagnostics#profiling', kind: 'official' },
  ],
  thinking: {
    model: 'PGO gives the compiler a map of where your program actually spends time, so it can inline and devirtualize harder on the hot paths and leave the cold ones alone. The map is only as good as the profile you feed it.',
    questions: [
      'Is the profile from production, or from something that behaves like production?',
      'Is the profile in the main package directory as default.pgo, or passed with -pgo?',
      'Which hot call sites did the compiler inline or devirtualize because of it?',
      'Will the profile stay useful as the code changes between releases?',
    ],
    approach: [
      'Collect CPU profiles from production instances under normal load, and merge several to smooth out quirks.',
      'Commit the merged profile as default.pgo next to the main package.',
      'Build, then benchmark or canary the new binary against the old one.',
      'Refresh the profile periodically from builds that already use PGO; stale profiles degrade gently.',
    ],
    rulesOfThumb: [
      'Expect a modest gain (single-digit percent is common); PGO is a free extra, not a rescue.',
      'A micro-benchmark profile optimizes the micro-benchmark, not the service.',
      'default.pgo applies to main packages; a library\'s profile is ignored by its users\' builds.',
    ],
    misconceptions: [
      { myth: 'PGO can fix a slow algorithm.', reality: 'It improves inlining and call dispatch; an O(n squared) loop stays O(n squared).' },
    ],
    models: ['measure-before-optimizing', 'find-the-bottleneck'],
  },
}
