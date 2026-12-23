/**
 * Sample specs for the "A" visualizations (rendered on the /lab page; also
 * serve as demos for content authors). Exec traces were checked against the
 * real programs with go1.27.5.
 */
import type { VizSpec } from '../types/viz.ts'

const PTR_CODE = `package main

import "fmt"

func double(p *int) {
	*p = *p * 2
}

func main() {
	x := 21
	p := &x
	double(p)
	fmt.Println(x, *p == x)
}
`

const DEFER_CODE = `package main

import "fmt"

func main() {
	defer fmt.Println("deferred 1")
	defer fmt.Println("deferred 2")
	s := make([]int, 0, 2)
	s = append(s, 1, 2)
	t := append(s, 3)
	fmt.Println(len(s), cap(s), len(t), cap(t))
}
`

const FACT_CODE = `package main

import "fmt"

func fact(n int) int {
	if n <= 1 {
		return 1
	}
	return n * fact(n-1)
}

func main() {
	r := fact(3)
	fmt.Println(r)
}
`

const X = '0xc000012080'

export const galleryA: { title: string; spec: VizSpec }[] = [
  {
    title: 'exec — pointers: changing a variable through *p',
    spec: {
      kind: 'exec',
      props: {
        title: 'Passing a pointer to a function',
        code: PTR_CODE,
        steps: [
          { line: 10, note: '`x := 21` creates an int variable in `main`\'s stack frame.', frames: [{ func: 'main', vars: [{ name: 'x', type: 'int', value: '21', addr: X }] }] },
          {
            line: 11,
            note: '`p := &x` stores the **address** of x in p. p is a `*int`: it points to x.',
            frames: [{ func: 'main', vars: [{ name: 'x', type: 'int', value: '21', addr: X }, { name: 'p', type: '*int', value: X, pointsTo: X }] }],
          },
          {
            line: 5,
            note: 'Calling `double(p)` pushes a new frame. Its parameter p is a **copy of the pointer** — it still points at main\'s x.',
            frames: [
              { func: 'main', vars: [{ name: 'x', type: 'int', value: '21', addr: X }, { name: 'p', type: '*int', value: X, pointsTo: X }] },
              { func: 'double(p *int)', vars: [{ name: 'p', type: '*int', value: X, pointsTo: X }] },
            ],
          },
          {
            line: 6,
            note: '`*p = *p * 2` reads x through the pointer (21) and writes 42 **into x itself**.',
            frames: [
              { func: 'main', vars: [{ name: 'x', type: 'int', value: '42', addr: X, changed: true }, { name: 'p', type: '*int', value: X, pointsTo: X }] },
              { func: 'double(p *int)', vars: [{ name: 'p', type: '*int', value: X, pointsTo: X }] },
            ],
          },
          {
            line: 13,
            note: '`double` returns and its frame is popped. x in main is **42** — the change survived.',
            frames: [{ func: 'main', vars: [{ name: 'x', type: 'int', value: '42', addr: X }, { name: 'p', type: '*int', value: X, pointsTo: X }] }],
          },
          {
            line: 14,
            note: 'Prints `42 true`: `*p` and `x` are the same variable.',
            frames: [{ func: 'main', vars: [{ name: 'x', type: 'int', value: '42', addr: X }, { name: 'p', type: '*int', value: X, pointsTo: X }] }],
            output: '42 true\n',
          },
        ],
      },
    },
  },
  {
    title: 'exec — defer order and slice backing arrays on the heap',
    spec: {
      kind: 'exec',
      props: {
        title: 'defer runs last-in, first-out',
        code: DEFER_CODE,
        steps: [
          { line: 6, note: '`defer` registers a call to run when main returns. The argument "deferred 1" is evaluated **now**.', frames: [{ func: 'main', vars: [], deferred: ['fmt.Println("deferred 1")'] }] },
          { line: 7, note: 'A second deferred call is pushed on top.', frames: [{ func: 'main', vars: [], deferred: ['fmt.Println("deferred 1")', 'fmt.Println("deferred 2")'] }] },
          {
            line: 8,
            note: '`make([]int, 0, 2)` allocates a backing array of 2 ints; s has **len 0, cap 2**.',
            frames: [{ func: 'main', vars: [{ name: 's', type: '[]int', value: '[]', pointsTo: 'a1' }], deferred: ['fmt.Println("deferred 1")', 'fmt.Println("deferred 2")'] }],
            heap: [{ id: 'a1', label: '[2]int backing array', fields: [{ name: '[0]', type: 'int', value: '0' }, { name: '[1]', type: 'int', value: '0' }] }],
          },
          {
            line: 9,
            note: 'Appending 2 values fits in the capacity: written **in place**, no new array.',
            frames: [{ func: 'main', vars: [{ name: 's', type: '[]int', value: '[1 2]', pointsTo: 'a1' }], deferred: ['fmt.Println("deferred 1")', 'fmt.Println("deferred 2")'] }],
            heap: [{ id: 'a1', label: '[2]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }] }],
          },
          {
            line: 10,
            note: 'len 3 > cap 2, so append allocates a **new array** (cap 4), copies 1 and 2, then adds 3. s still uses the old array.',
            frames: [
              {
                func: 'main',
                vars: [
                  { name: 's', type: '[]int', value: '[1 2]', pointsTo: 'a1' },
                  { name: 't', type: '[]int', value: '[1 2 3]', pointsTo: 'a2' },
                ],
                deferred: ['fmt.Println("deferred 1")', 'fmt.Println("deferred 2")'],
              },
            ],
            heap: [
              { id: 'a1', label: '[2]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }] },
              {
                id: 'a2',
                label: '[4]int backing array',
                fields: [
                  { name: '[0]', type: 'int', value: '1' },
                  { name: '[1]', type: 'int', value: '2' },
                  { name: '[2]', type: 'int', value: '3' },
                  { name: '[3]', type: 'int', value: '0' },
                ],
              },
            ],
          },
          {
            line: 11,
            note: 'Prints `2 2 3 4`.',
            frames: [
              {
                func: 'main',
                vars: [
                  { name: 's', type: '[]int', value: '[1 2]', pointsTo: 'a1' },
                  { name: 't', type: '[]int', value: '[1 2 3]', pointsTo: 'a2' },
                ],
                deferred: ['fmt.Println("deferred 1")', 'fmt.Println("deferred 2")'],
              },
            ],
            heap: [
              { id: 'a1', label: '[2]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }] },
              {
                id: 'a2',
                label: '[4]int backing array',
                fields: [
                  { name: '[0]', type: 'int', value: '1' },
                  { name: '[1]', type: 'int', value: '2' },
                  { name: '[2]', type: 'int', value: '3' },
                  { name: '[3]', type: 'int', value: '0' },
                ],
              },
            ],
            output: '2 2 3 4\n',
          },
          {
            line: 12,
            note: 'main is returning, so deferred calls run — **last registered first**: prints `deferred 2`. Locals are gone; the arrays are now unreachable.',
            frames: [{ func: 'main', vars: [], deferred: ['fmt.Println("deferred 1")'] }],
            heap: [
              { id: 'a1', label: '[2]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }], reachable: false },
              { id: 'a2', label: '[4]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }, { name: '[2]', type: 'int', value: '3' }, { name: '[3]', type: 'int', value: '0' }], reachable: false },
            ],
            output: '2 2 3 4\ndeferred 2\n',
          },
          {
            line: 12,
            note: 'Then `deferred 1`. main has returned; the program exits.',
            frames: [{ func: 'main', vars: [], deferred: [] }],
            heap: [
              { id: 'a1', label: '[2]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }], reachable: false },
              { id: 'a2', label: '[4]int backing array', fields: [{ name: '[0]', type: 'int', value: '1' }, { name: '[1]', type: 'int', value: '2' }, { name: '[2]', type: 'int', value: '3' }, { name: '[3]', type: 'int', value: '0' }], reachable: false },
            ],
            output: '2 2 3 4\ndeferred 2\ndeferred 1\n',
          },
        ],
      },
    },
  },
  {
    title: 'exec — recursion: the call stack grows and shrinks',
    spec: {
      kind: 'exec',
      props: {
        title: 'fact(3) on the call stack',
        code: FACT_CODE,
        steps: [
          { line: 13, note: 'main calls `fact(3)`.', frames: [{ func: 'main', vars: [] }] },
          { line: 6, note: 'A new frame for fact with n = 3. `3 <= 1` is false.', frames: [{ func: 'main', vars: [] }, { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] }] },
          { line: 9, note: 'To compute `3 * fact(2)`, it must first call fact(2).', frames: [{ func: 'main', vars: [] }, { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] }] },
          {
            line: 6,
            note: 'Each call gets **its own** n. Now n = 2.',
            frames: [{ func: 'main', vars: [] }, { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] }, { func: 'fact(2)', vars: [{ name: 'n', type: 'int', value: '2' }] }],
          },
          {
            line: 9,
            note: 'Calls fact(1).',
            frames: [{ func: 'main', vars: [] }, { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] }, { func: 'fact(2)', vars: [{ name: 'n', type: 'int', value: '2' }] }],
          },
          {
            line: 6,
            note: 'n = 1: `1 <= 1` is **true** — the base case.',
            frames: [
              { func: 'main', vars: [] },
              { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] },
              { func: 'fact(2)', vars: [{ name: 'n', type: 'int', value: '2' }] },
              { func: 'fact(1)', vars: [{ name: 'n', type: 'int', value: '1' }] },
            ],
          },
          {
            line: 7,
            note: 'fact(1) returns **1**; its frame is popped next.',
            frames: [
              { func: 'main', vars: [] },
              { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] },
              { func: 'fact(2)', vars: [{ name: 'n', type: 'int', value: '2' }] },
              { func: 'fact(1)', vars: [{ name: 'n', type: 'int', value: '1' }] },
            ],
          },
          {
            line: 9,
            note: 'Back in fact(2): `2 * 1` = **2** is returned.',
            frames: [{ func: 'main', vars: [] }, { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] }, { func: 'fact(2)', vars: [{ name: 'n', type: 'int', value: '2' }] }],
          },
          { line: 9, note: 'Back in fact(3): `3 * 2` = **6** is returned.', frames: [{ func: 'main', vars: [] }, { func: 'fact(3)', vars: [{ name: 'n', type: 'int', value: '3' }] }] },
          { line: 13, note: 'main receives 6 and stores it in r.', frames: [{ func: 'main', vars: [{ name: 'r', type: 'int', value: '6' }] }] },
          { line: 14, note: 'Prints `6`.', frames: [{ func: 'main', vars: [{ name: 'r', type: 'int', value: '6' }] }], output: '6\n' },
        ],
      },
    },
  },
  {
    title: 'slice — aliasing, then append detaches',
    spec: { kind: 'slice', props: { initial: [1, 2, 3], cap: 4, script: ['t := s[1:3]', 't[0] = 20', 't = append(t, 99)', 't = append(t, 100)', 't[0] = 7', 'fmt.Println(s, t)'] } },
  },
  {
    title: 'slice — growth from empty (cap 0 → 1 → 2 → 4 → 8)',
    spec: { kind: 'slice', props: { initial: [], script: ['s = append(s, 1)', 's = append(s, 2)', 's = append(s, 3)', 's = append(s, 4, 5)', 's = append(s, 6, 7, 8, 9, 10, 11)', 'len(s)', 'cap(s)'] } },
  },
  {
    title: 'slice — full slice expression limits capacity',
    spec: { kind: 'slice', props: { initial: [10, 20, 30, 40, 50], script: ['a := s[0:2]', 'b := s[0:2:2]', 'a = append(a, 1)', 'b = append(b, 2)', 'fmt.Println(s, a, b)', 'c := s[1:9]'] } },
  },
  { title: 'bits — int8 overflow and conversion', spec: { kind: 'bits', props: { type: 'int8', initial: 127, allowTypeSwitch: true } } },
  { title: 'bits — uint8 wrap-around', spec: { kind: 'bits', props: { type: 'uint8', initial: 200, allowTypeSwitch: true } } },
  { title: 'bits — int16 (fixed type)', spec: { kind: 'bits', props: { type: 'int16', initial: -2 } } },
  { title: 'utf8 — accents and CJK', spec: { kind: 'utf8', props: { initial: 'héllo, 世界' } } },
  { title: 'utf8 — emoji (4-byte runes)', spec: { kind: 'utf8', props: { initial: 'Go 🚀' } } },
  { title: 'toolchain — go run', spec: { kind: 'toolchain', props: { command: 'run' } } },
  { title: 'toolchain — go build', spec: { kind: 'toolchain', props: { command: 'build' } } },
  { title: 'toolchain — go install', spec: { kind: 'toolchain', props: { command: 'install' } } },
  { title: 'expr — precedence', spec: { kind: 'expr', props: { initial: '1 + 2 * 3 == 7 && !false' } } },
  {
    title: 'expr — short-circuit and integer division',
    spec: { kind: 'expr', props: { initial: 'false && 10 / 2 == 5', presets: ['10 / 3', '-10 / 3', '-10 % 3', '10 % -3', '1 > 2 || 7 % 2 == 1', 'true || 1 / 1 == 1', '1 << 2 + 1', '5 / 0'] } },
  },
  { title: 'flow — if / else if / else', spec: { kind: 'flow', props: { program: 'if-else' } } },
  { title: 'flow — switch', spec: { kind: 'flow', props: { program: 'switch' } } },
  { title: 'flow — switch with fallthrough', spec: { kind: 'flow', props: { program: 'switch-fallthrough' } } },
  { title: 'flow — classic for loop', spec: { kind: 'flow', props: { program: 'for-classic' } } },
  { title: 'flow — for as while', spec: { kind: 'flow', props: { program: 'for-while' } } },
  { title: 'flow — break and continue', spec: { kind: 'flow', props: { program: 'break-continue' } } },
  {
    title: 'exec — scope panel: := in a loop body shadows the outer n',
    spec: {
      kind: 'exec',
      props: {
        title: 'Two n variables',
        code: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tn := 1\n\tfor i := 0; i < 2; i++ {\n\t\tn := n * 10\n\t\tfmt.Println(i, n)\n\t}\n\tfmt.Println(n)\n}\n',
        steps: [
          { line: 6, note: '`n := 1` declares `n` in the function block of `main`.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }] }], scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }] },
          { line: 7, note: 'The `for` header opens an implicit block holding `i`.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }, { name: 'i', type: 'int', value: '0' }] }], scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }, { block: 'for block', names: ['i'] }] },
          { line: 8, note: 'The body is another block. On the right of `:=`, `n` is still the outer one (a new name is in scope only after its declaration), so the inner `n` is `1 * 10`.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }, { name: 'i', type: 'int', value: '0' }] }, { func: 'loop body (block, not a frame)', vars: [{ name: 'n', type: 'int', value: '10' }] }], scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }, { block: 'for block', names: ['i'] }, { block: 'loop body', names: ['n'] }] },
          { line: 9, note: 'Inside the body, `n` means the inner one.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }, { name: 'i', type: 'int', value: '0' }] }, { func: 'loop body (block, not a frame)', vars: [{ name: 'n', type: 'int', value: '10' }] }], output: '0 10\n', scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }, { block: 'for block', names: ['i'] }, { block: 'loop body', names: ['n'] }] },
          { line: 8, note: 'Second iteration: a fresh body block and a fresh inner `n`. The outer `n` was never changed, so it is `1 * 10` again.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }, { name: 'i', type: 'int', value: '1' }] }, { func: 'loop body (block, not a frame)', vars: [{ name: 'n', type: 'int', value: '10' }] }], output: '0 10\n', scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }, { block: 'for block', names: ['i'] }, { block: 'loop body', names: ['n'] }] },
          { line: 9, note: 'Prints the inner `n` again.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }, { name: 'i', type: 'int', value: '1' }] }, { func: 'loop body (block, not a frame)', vars: [{ name: 'n', type: 'int', value: '10' }] }], output: '0 10\n1 10\n', scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }, { block: 'for block', names: ['i'] }, { block: 'loop body', names: ['n'] }] },
          { line: 11, note: 'The loop is over: `i` and the inner `n` are out of scope, and `n` is main\'s again, still `1`.', frames: [{ func: 'main', vars: [{ name: 'n', type: 'int', value: '1' }] }], output: '0 10\n1 10\n1\n', scope: [{ block: 'package main', names: ['main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['n'] }] },
        ],
      },
    },
  },
]
