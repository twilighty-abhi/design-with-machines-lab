import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import (
	"fmt"
	"slices"
)

// MedianOfSquares returns the median of the squares of xs (len(xs) <= 64).
// It must not modify xs.
func MedianOfSquares(xs []int) int {
	sq := make([]int, len(xs))
	for i, x := range xs {
		sq[i] = x * x
	}
	slices.Sort(sq)
	return sq[len(sq)/2]
}

func main() {
	fmt.Println(MedianOfSquares([]int{3, -1, 2, 5, -4}))
}`

const exSolution = `package main

import (
	"fmt"
	"slices"
)

// MedianOfSquares returns the median of the squares of xs (len(xs) <= 64).
// It must not modify xs.
func MedianOfSquares(xs []int) int {
	var arr [64]int // constant size: fits in the stack frame
	sq := arr[:len(xs)]
	for i, x := range xs {
		sq[i] = x * x
	}
	slices.Sort(sq)
	return sq[len(sq)/2]
}

func main() {
	fmt.Println(MedianOfSquares([]int{3, -1, 2, 5, -4}))
}`

export const lesson: Lesson = {
  id: 'l6-compiler-inspecting',
  moduleId: 'l6-m14-compiler-fundamentals',
  title: 'Inspecting compiler output',
  minutes: 14,
  glossary: ['ssa', 'inlining', 'escape-analysis', 'bounds-check-elimination', 'abi-internal'],
  objectives: [
    'Read -gcflags=-m output for inlining and escape decisions, and -m=2 for the reasons',
    'Read the assembly from -gcflags=-S well enough to spot calls, loops and bounds checks',
    'Dump a function\'s SSA passes with GOSSAFUNC and find where a check was removed',
    'Use these tools to confirm an optimization instead of guessing',
  ],
  skills: ['performance', 'fundamentals'],
  intro: md(
    "The compiler decides a lot without telling you: which calls are inlined, which values live on the heap, which bounds checks remain. When a benchmark or profile says a function is hot, these decisions are often the explanation, and the compiler will report every one of them if you ask.",
    "Three switches cover most needs. `-gcflags=-m` prints optimization decisions in plain English. `-gcflags=-S` prints the generated assembly. `GOSSAFUNC=name` writes an HTML page showing the function after every SSA pass. All output in this lesson was recorded with Go 1.27.5 on linux/amd64 from one small program.",
  ),
  analogy: md(
    "It's like asking a chef to narrate while cooking. `-m` is the running commentary (\"I'll prep these two together, this one goes in the fridge\"), `-S` is the exact sequence of knife strokes, and `GOSSAFUNC` is a photo of the dish after each step. You don't need them for every meal, but they settle arguments about why one dish takes so long.",
  ),
  internals: md(
    "### -gcflags=-m: inlining and escape analysis",
    "For the example program below (recorded):",
    fence(`$ go build -gcflags=-m .
./main.go:7:6: can inline add
./main.go:9:6: can inline sum
./main.go:17:6: can inline newPoint
./main.go:19:6: can inline third
./main.go:12:14: inlining call to add
./main.go:22:15: inlining call to newPoint
./main.go:23:17: inlining call to sum
./main.go:23:45: inlining call to third
./main.go:23:13: inlining call to fmt.Println
./main.go:23:17: inlining call to add
./main.go:9:10: xs does not escape
./main.go:17:41: &point{...} escapes to heap
./main.go:19:12: xs does not escape
./main.go:22:15: &point{...} does not escape
./main.go:23:13: ... argument does not escape
./main.go:23:17: ~r0 escapes to heap
./main.go:23:23: []int{...} does not escape
./main.go:23:36: p.x escapes to heap
./main.go:23:45: ~r0 escapes to heap
./main.go:23:51: []int{...} does not escape`, 'text'),
    "- `can inline f` means `f`'s body is cheap enough (budget **80** in the gc compiler); `inlining call to f` marks each call site where it happened.\n- `&point{...} escapes to heap` at line 17 is about `newPoint` compiled **standalone**: the pointer is returned, so the object must outlive the frame. At line 22, after inlining into `main`, the **same** allocation `does not escape`. Inlining often removes allocations.\n- Line 23:17 shows `add` inlined a second time: once `sum` is inlined into `main`, its call to `add` comes along.\n- The two `~r0 escapes to heap` lines (the results of `sum` and `third`) and `p.x escapes to heap` are the values converted to `any` for `fmt.Println`; boxing into an interface can allocate (the interface lessons cover this).",
    "`-m=2` adds the reasons and costs:",
    fence(`./main.go:7:6: can inline add with cost 4 as: func(int, int) int { return a + b }
./main.go:9:6: can inline sum with cost 32 as: func([]int) int { total := 0; for loop; return total }
./main.go:17:6: can inline newPoint with cost 7 as: func(int, int) *point { return &point{...} }`, 'text'),
    "A function over budget is reported as `cannot inline f: function too complex: cost 241 exceeds budget 80`.",
    "### -gcflags=-S: assembly",
    "`go build -gcflags=-S` prints Go's assembler syntax (Plan 9 style: `MOVQ src, dst`). Recorded for `sum` after inlining `add`, trimmed for reading: offset columns, FUNCDATA/PCDATA metadata, the argument spill and a padding NOP removed, paths shortened, and `//` comments added:",
    fence(`main.sum STEXT nosplit size=28 args=0x18 locals=0x0
	(main.go:11)	XORL	CX, CX           // i = 0
	(main.go:11)	XORL	DX, DX           // total = 0
	(main.go:11)	JMP	19
	(main.go:7)	ADDQ	(AX)(CX*8), DX   // total += xs[i]  (add, inlined)
	(main.go:11)	INCQ	CX               // i++
	(main.go:11)	CMPQ	BX, CX           // len(xs) > i ?
	(main.go:11)	JGT	11
	(main.go:14)	MOVQ	DX, AX           // return total
	(main.go:14)	RET`, 'text'),
    "No `CALL` (add was inlined) and no bounds check: the loop condition `i < len(xs)` proves every `xs[i]` is in range. Compare `third`, which reads `xs[2]` with nothing proving `len(xs) > 2` (trimmed the same way):",
    fence(`main.third STEXT nosplit size=27 args=0x18 locals=0x8
	(main.go:19)	CMPQ	BX, $2
	(main.go:19)	JLS	21
	(main.go:19)	MOVQ	16(AX), AX       // xs[2]
	(main.go:19)	POPQ	BP
	(main.go:19)	RET
	(main.go:19)	CALL	runtime.panicBounds(SB)`, 'text'),
    "In Go's amd64 register ABI (`ABIInternal`), a slice argument arrives as pointer in `AX`, length in `BX`, capacity in `CX`, and an `int` result is returned in `AX`. `go build -gcflags='-d=ssa/check_bce/debug=1'` lists the remaining checks directly: here a single `./main.go:19:37: Found IsInBounds`.",
    "### GOSSAFUNC: SSA, pass by pass",
    fence(`$ GOSSAFUNC=third go build .
# example.com/insp
dumped SSA for third,1 to ./ssa.html`, 'text'),
    "`ssa.html` has one column per pass (`start`, `opt`, `prove`, `check bce`, `lower`, `regalloc`, `genssa` and about fifty more); click a value to highlight it across columns. The `start` column for `third`, excerpted:",
    fence(`b1:
    v6 (19) = Arg <[]int> {xs}
    v8 (?) = Const64 <int> [2]
    v9 (19) = SliceLen <int> v6
    v10 (19) = IsInBounds <bool> v8 v9
    If v10 → b2 b3 (likely)
b2: ← b1
    v13 (19) = SlicePtr <*int> v6
    v14 (19) = PtrIndex <*int> v13 v8
    v16 (19) = Load <int> v14 v15
    Ret v17
b3: ← b1
    v12 (19) = PanicBounds <mem> [0] v8 v9 v11
    Exit v12`, 'text'),
    "Every value is assigned exactly once (`v1`, `v2`, ...), and blocks (`b1`, `b2`, `b3`) form the control-flow graph. The `prove` pass tries to show `IsInBounds` is always true and delete branch `b3`; for `third` it can't, so the check survives to the assembly above.",
    "All of this output is gc implementation detail: formats, budgets and pass names change between releases.",
  ),
  deepDive: md(
    "### Helping the prover",
    fence(`func third(xs []int) int {
	_ = xs[2] // one early check; later xs[0], xs[1], xs[2] need none
	return xs[0] + xs[1] + xs[2]
}`),
    "A single early index (or `if len(xs) < 3 { return 0 }`) lets `prove` remove the following checks. This is the pattern `encoding/binary` uses. Only do this in code a profile says is hot, and confirm with `check_bce`.",
    "### Variable-size make",
    "`make([]T, n)` with a non-constant `n` can't get a fixed stack slot. Since Go 1.25 the compiler reserves a small stack buffer (32 bytes by default) for non-escaping variable-size `make`s and falls back to the heap when `n` is larger. `-m` can say `does not escape` and the call still allocates; `testing.AllocsPerRun` is the final word.",
    "### Disassembling a binary",
    "`go tool objdump -s 'main\\.sum' ./binary` disassembles a built executable in the same syntax, useful when you only have the binary or want to see the code after linking.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type point struct{ x, y int }

func add(a, b int) int { return a + b }

func sum(xs []int) int {
	total := 0
	for i := 0; i < len(xs); i++ {
		total = add(total, xs[i])
	}
	return total
}

func newPoint(x, y int) *point { return &point{x, y} }

func third(xs []int) int { return xs[2] }

func main() {
	p := newPoint(1, 2)
	fmt.Println(sum([]int{1, 2, 3}), p.x, third([]int{4, 5, 6}))
}`,
    expectedOutput: '6 1 6',
  },
  walkthrough: [
    { lines: [7, 7], text: "`add` costs 4 units, far under the budget of 80, so the compiler inlines it into `sum`. The assembly for `sum` has no call, just `ADDQ (AX)(CX*8), DX`." },
    { lines: [9, 15], text: "The loop condition `i < len(xs)` proves `xs[i]` is in bounds, so the SSA `prove` pass removes the check. `xs does not escape`: `sum` only reads the slice." },
    { lines: [17, 17], text: "Compiled on its own, `newPoint` returns a pointer, so `&point{...} escapes to heap`." },
    { lines: [19, 19], text: "`xs[2]` with no length information keeps a bounds check: `CMPQ BX, $2` and a call to `runtime.panicBounds` on failure. `check_bce` reports it at column 37." },
    { lines: [21, 24], text: "In `main`, `newPoint` is inlined and the point no longer escapes, so it lives on the stack. The arguments to `fmt.Println` are converted to `any` and escape. The program prints `6 1 6`; the interesting output is the compiler's, recorded in Internals." },
  ],
  mistakes: [
    {
      title: 'Reading "escapes to heap" in the callee as the final word',
      explanation: "`newPoint`'s standalone compilation says `escapes to heap`, but every call site where it is inlined may keep the value on the stack, as line 22 shows. Look at the call site's line, or measure with `testing.AllocsPerRun`.",
    },
    {
      title: 'Forgetting -gcflags only applies to the named packages',
      wrong: `go build -gcflags=-m ./cmd/server   # wondering why internal/cache prints nothing`,
      right: `go build -gcflags='example.com/app/internal/cache=-m' ./cmd/server
go build -gcflags='all=-m' ./cmd/server   # very noisy`,
      explanation: "Without a pattern, the flags apply only to the packages listed. Target the package you're investigating rather than `all`.",
    },
    {
      title: 'Optimizing from assembly before profiling',
      explanation: "Removing a bounds check saves roughly a compare and a predictable branch. In a function that takes 0.1% of CPU that's invisible. Use these tools to explain what a profile shows is hot, not to hunt for work.",
    },
  ],
  bestPractices: [
    "Start with `-gcflags=-m` on the hot package; add `-m=2` to learn why something didn't inline.",
    "Read escape results at the call site, and confirm with `testing.AllocsPerRun`.",
    "Use `-d=ssa/check_bce/debug=1` to list bounds checks instead of reading all the assembly.",
    "Use `GOSSAFUNC` when you need to see which pass did (or didn't) remove something.",
    "Re-check after Go upgrades: these decisions are implementation details and do change.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: '`-m` reports `cannot inline parse: function too complex: cost 214 exceeds budget 80`. What does it mean?',
      options: [
        '`parse` has a compile error',
        'The function\'s estimated size exceeds the inliner\'s budget, so calls to it stay real calls (unless PGO marks a call site hot)',
        '`parse` uses too much stack and will be moved to the heap',
        'The function will be inlined after a warm-up period at run time',
      ],
      answer: 1,
      explanation: "The gc inliner estimates a cost per function and inlines below the budget of 80. PGO can raise the budget for hot call sites.",
    },
    {
      kind: 'mcq',
      prompt: 'Which command lists the bounds checks that remain in a package?',
      options: [
        "`go vet -bounds .`",
        "`go build -gcflags='-d=ssa/check_bce/debug=1' .`",
        "`go test -race .`",
        "`go build -ldflags=-bce .`",
      ],
      answer: 1,
      explanation: "The `check_bce` debug flag prints `Found IsInBounds` (or `IsSliceInBounds`) at each remaining check.",
    },
    {
      kind: 'mcq',
      prompt: '`check_bce` reports a bounds check for each of `b[0]`, `b[1]`, `b[2]` and `b[3]`. Which single line added at the top of the function leaves only one check?',
      code: `func decode(b []byte) uint32 {
	// add a line here
	return uint32(b[0]) |
		uint32(b[1])<<8 |
		uint32(b[2])<<16 |
		uint32(b[3])<<24
}`,
      options: ['`_ = b[0]`', '`_ = b[3]`', '`_ = len(b)`', '`b = b[1:]`'],
      answer: 1,
      explanation: "Indexing the largest element first proves `len(b) > 3`, so `b[0]`..`b[3]` need no further checks. This is exactly what `encoding/binary.LittleEndian.Uint32` does. `_ = b[0]` only proves `len(b) > 0`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `GOSSAFUNC=third go build .` produce?',
      options: [
        'A CPU profile of `third`',
        'An ssa.html file showing `third` after each SSA pass',
        'The Go source of `third` after inlining',
        'A binary with only `third` optimized',
      ],
      answer: 1,
      explanation: "It dumps the SSA form of the named function after every compiler pass to `ssa.html`, alongside the source and AST.",
    },
  ],
  exercises: [
    {
      id: 'l6-compiler-inspecting-ex1',
      title: 'Keep the scratch buffer on the stack',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`MedianOfSquares` is called millions of times, always with at most 64 numbers. `-gcflags=-m` reports `make([]int, len(xs)) does not escape`, yet `testing.AllocsPerRun` shows one allocation per call: a non-constant-size `make` only gets a stack buffer when it is tiny (32 bytes by default since Go 1.25), and 64 ints are 512 bytes.",
        "Change it so it allocates **nothing**, returns the same results and does not modify `xs`. The test checks both.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "The compiler can put a value on the stack only if it knows the size at compile time and the value doesn't escape.",
        "You know an upper bound: 64. Declare `var arr [64]int` and slice it.",
        "`sq := arr[:len(xs)]` gives a slice backed by the stack array; `slices.Sort` doesn't make it escape.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestMedianOfSquares(t *testing.T) {
	if got := MedianOfSquares([]int{3, -1, 2, 5, -4}); got != 9 {
		t.Fatalf("got %d, want 9", got)
	}
	if got := MedianOfSquares([]int{7}); got != 49 {
		t.Fatalf("got %d, want 49", got)
	}
	xs := []int{1, 2, 3, 4}
	MedianOfSquares(xs)
	if xs[0] != 1 || xs[3] != 4 {
		t.Fatal("input must not be modified")
	}
}

func TestMedianOfSquaresAllocs(t *testing.T) {
	xs := make([]int, 64)
	for i := range xs {
		xs[i] = 64 - i
	}
	if n := testing.AllocsPerRun(100, func() { MedianOfSquares(xs) }); n != 0 {
		t.Fatalf("MedianOfSquares allocates %.0f times per call; want 0 (check -gcflags=-m)", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: correct medians and zero allocations per call.',
    },
  ],
  summary: [
    '-gcflags=-m shows inlining and escape decisions; -m=2 adds costs and reasons (inline budget 80).',
    'Escape results differ between a function compiled alone and the same code inlined at a call site.',
    '-gcflags=-S shows assembly: look for CALLs, loops and runtime.panicBounds.',
    '-d=ssa/check_bce/debug=1 lists remaining bounds checks; GOSSAFUNC dumps SSA after every pass.',
    'These are gc implementation details: use them to explain profiles, and re-check after upgrades.',
  ],
  furtherReading: [
    { title: 'Introduction to the Go compiler (cmd/compile README)', url: 'https://go.dev/src/cmd/compile/README.md', kind: 'official' },
    { title: 'A Quick Guide to Go\'s Assembler', url: 'https://go.dev/doc/asm', kind: 'official' },
    { title: 'cmd/compile documentation (flags)', url: 'https://pkg.go.dev/cmd/compile', kind: 'package' },
    { title: 'Go 1.25 release notes (stack-allocated slices)', url: 'https://go.dev/doc/go1.25', kind: 'official' },
  ],
  thinking: {
    model: 'When you want to know whether the compiler did something, ask it rather than guess: -m for inlining and escapes, -S for the machine code, GOSSAFUNC for each optimization pass. These are microscopes for confirming a hypothesis that a profile gave you.',
    questions: [
      'What did the profile say is hot, and what do I expect the compiler did there?',
      'Was the function inlined, and did the value stay on the stack?',
      'Is there a call, a bounds check or an allocation inside the loop in the assembly?',
      'Which SSA pass removed (or failed to remove) the check I care about?',
    ],
    approach: [
      'State the hypothesis from the profile, for example "this loop does a bounds check every iteration".',
      'Use -gcflags=-m (or -m=2 for reasons) on the package to check inlining and escapes.',
      'Look at -S output for the function, scanning for CALL instructions and panicIndex calls in the loop.',
      'If needed, dump GOSSAFUNC=Name to see which pass changed things, then confirm the effect with a benchmark.',
    ],
    rulesOfThumb: [
      'Read decisions at the call site after inlining, not only in the callee.',
      'You do not need to read assembly fluently: spotting calls, loops and checks covers most questions.',
      'Never start from assembly; start from a profile and come here to confirm.',
    ],
    misconceptions: [
      { myth: 'Seeing a bounds check in the assembly means the code is slow.', reality: 'A predictable branch is often almost free; only a benchmark shows whether removing it matters.' },
    ],
    models: ['predict-then-check', 'measure-before-optimizing'],
  },
}
