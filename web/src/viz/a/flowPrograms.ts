/**
 * Built-in programs for FlowViz: Go source, a hand-laid-out flowchart and a
 * tracer that produces the exact executed path for a given input.
 * Every trace's output is verified against the real Go program.
 */
import type { FlowVizProps } from '../../types/viz.ts'

export type FlowProgramId = FlowVizProps['program']
export type NodeKind = 'start' | 'end' | 'proc' | 'dec' | 'io'

export interface FNode {
  id: string
  kind: NodeKind
  label: string
  x: number
  y: number
  /** 1-based source line. */
  line?: number
}
export interface FEdge {
  from: string
  to: string
  label?: string
  /** Intermediate waypoints (orthogonal routing). */
  via?: [number, number][]
}
export interface FStep {
  node: string
  vars: [string, string][]
  out: string
  note: string
}
export interface FlowInput {
  name: string
  kind: 'range' | 'select'
  min?: number
  max?: number
  options?: string[]
  initial: string
}
export interface FlowProgram {
  title: string
  input: FlowInput
  code: (v: string) => string
  nodes: FNode[]
  edges: FEdge[]
  width: number
  height: number
  trace: (v: string) => FStep[]
}

const HEAD = 'package main\n\nimport "fmt"\n\nfunc main() {\n'
const q = (s: string) => JSON.stringify(s)

/** Helper that records steps with cumulative output. */
function recorder() {
  const steps: FStep[] = []
  let out = ''
  return {
    steps,
    step(node: string, vars: [string, string][], note: string) {
      steps.push({ node, vars, out, note })
    },
    print(node: string, vars: [string, string][], text: string, note: string) {
      out += text + '\n'
      steps.push({ node, vars, out, note })
    },
  }
}

const ifElse: FlowProgram = {
  title: 'if / else if / else',
  input: { name: 'score', kind: 'range', min: 0, max: 100, initial: '82' },
  code: (v) =>
    HEAD +
    `\tscore := ${v}\n\tif score >= 90 {\n\t\tfmt.Println("A")\n\t} else if score >= 75 {\n\t\tfmt.Println("B")\n\t} else if score >= 50 {\n\t\tfmt.Println("C")\n\t} else {\n\t\tfmt.Println("F")\n\t}\n\tfmt.Println("done")\n}\n`,
  width: 460,
  height: 520,
  nodes: [
    { id: 'start', kind: 'start', label: 'start', x: 150, y: 24 },
    { id: 'set', kind: 'proc', label: 'score := …', x: 150, y: 76, line: 6 },
    { id: 'd1', kind: 'dec', label: 'score >= 90', x: 150, y: 146, line: 7 },
    { id: 'pA', kind: 'io', label: 'Println("A")', x: 340, y: 146, line: 8 },
    { id: 'd2', kind: 'dec', label: 'score >= 75', x: 150, y: 226, line: 9 },
    { id: 'pB', kind: 'io', label: 'Println("B")', x: 340, y: 226, line: 10 },
    { id: 'd3', kind: 'dec', label: 'score >= 50', x: 150, y: 306, line: 11 },
    { id: 'pC', kind: 'io', label: 'Println("C")', x: 340, y: 306, line: 12 },
    { id: 'pF', kind: 'io', label: 'Println("F")', x: 150, y: 380, line: 14 },
    { id: 'done', kind: 'io', label: 'Println("done")', x: 150, y: 440, line: 16 },
    { id: 'end', kind: 'end', label: 'end', x: 150, y: 496 },
  ],
  edges: [
    { from: 'start', to: 'set' },
    { from: 'set', to: 'd1' },
    { from: 'd1', to: 'pA', label: 'true' },
    { from: 'd1', to: 'd2', label: 'false' },
    { from: 'd2', to: 'pB', label: 'true' },
    { from: 'd2', to: 'd3', label: 'false' },
    { from: 'd3', to: 'pC', label: 'true' },
    { from: 'd3', to: 'pF', label: 'false' },
    { from: 'pA', to: 'done', via: [[440, 146], [440, 440]] },
    { from: 'pB', to: 'done', via: [[440, 226], [440, 440]] },
    { from: 'pC', to: 'done', via: [[440, 306], [440, 440]] },
    { from: 'pF', to: 'done' },
    { from: 'done', to: 'end' },
  ],
  trace: (v) => {
    const score = Number(v)
    const r = recorder()
    const vars: [string, string][] = [['score', String(score)]]
    r.step('start', [], 'The program starts in `main`.')
    r.step('set', vars, `\`score := ${score}\` declares score.`)
    const conds: [string, number, string, string][] = [
      ['d1', 90, 'pA', 'A'],
      ['d2', 75, 'pB', 'B'],
      ['d3', 50, 'pC', 'C'],
    ]
    let printed = false
    for (const [d, lim, p, g] of conds) {
      const ok = score >= lim
      r.step(d, vars, `\`score >= ${lim}\` → ${score} >= ${lim} is **${ok}**${ok ? `, so this branch runs and the rest of the chain is skipped.` : ', try the next condition.'}`)
      if (ok) {
        r.print(p, vars, g, `Prints **${g}**.`)
        printed = true
        break
      }
    }
    if (!printed) r.print('pF', vars, 'F', 'No condition was true, so the `else` block runs: prints **F**.')
    r.print('done', vars, 'done', 'After the if/else chain, execution continues with the next statement.')
    r.step('end', vars, '`main` returns; the program exits.')
    return r.steps
  },
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Funday']
const switchDay: FlowProgram = {
  title: 'switch with multiple values per case',
  input: { name: 'day', kind: 'select', options: DAYS, initial: 'Sat' },
  code: (v) =>
    HEAD +
    `\tday := ${q(v)}\n\tswitch day {\n\tcase "Sat", "Sun":\n\t\tfmt.Println("weekend")\n\tcase "Mon", "Tue", "Wed", "Thu", "Fri":\n\t\tfmt.Println("weekday")\n\tdefault:\n\t\tfmt.Println("not a day")\n\t}\n}\n`,
  width: 460,
  height: 440,
  nodes: [
    { id: 'start', kind: 'start', label: 'start', x: 150, y: 24 },
    { id: 'set', kind: 'proc', label: 'day := …', x: 150, y: 76, line: 6 },
    { id: 'sw', kind: 'proc', label: 'switch day', x: 150, y: 128, line: 7 },
    { id: 'c1', kind: 'dec', label: 'case "Sat", "Sun"', x: 150, y: 196, line: 8 },
    { id: 'p1', kind: 'io', label: 'Println("weekend")', x: 360, y: 196, line: 9 },
    { id: 'c2', kind: 'dec', label: 'case "Mon"…"Fri"', x: 150, y: 276, line: 10 },
    { id: 'p2', kind: 'io', label: 'Println("weekday")', x: 360, y: 276, line: 11 },
    { id: 'pd', kind: 'io', label: 'default: Println(…)', x: 150, y: 350, line: 13 },
    { id: 'end', kind: 'end', label: 'end', x: 150, y: 412 },
  ],
  edges: [
    { from: 'start', to: 'set' },
    { from: 'set', to: 'sw' },
    { from: 'sw', to: 'c1' },
    { from: 'c1', to: 'p1', label: 'match' },
    { from: 'c1', to: 'c2', label: 'no' },
    { from: 'c2', to: 'p2', label: 'match' },
    { from: 'c2', to: 'pd', label: 'no' },
    { from: 'p1', to: 'end', via: [[448, 196], [448, 412]] },
    { from: 'p2', to: 'end', via: [[448, 276], [448, 412]] },
    { from: 'pd', to: 'end' },
  ],
  trace: (day) => {
    const r = recorder()
    const vars: [string, string][] = [['day', q(day)]]
    r.step('start', [], 'The program starts in `main`.')
    r.step('set', vars, `\`day := ${q(day)}\``)
    r.step('sw', vars, '`switch day` evaluates `day` once, then compares it with each case, top to bottom.')
    const tried1: string[] = []
    let m1 = false
    for (const c of ['Sat', 'Sun']) {
      tried1.push(`${q(day)} == ${q(c)}`)
      if (day === c) { m1 = true; break }
    }
    r.step('c1', vars, `Compare left to right: ${tried1.map((t) => '`' + t + '`').join(', then ')} → **${m1 ? 'match' : 'no match'}**.`)
    if (m1) {
      r.print('p1', vars, 'weekend', 'Prints **weekend**. The case body ends the switch — Go cases do **not** fall through, no `break` needed.')
    } else {
      const wk = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
      const idx = wk.indexOf(day)
      const tried = idx >= 0 ? wk.slice(0, idx + 1) : wk
      r.step('c2', vars, `Compare ${tried.map((c) => '`' + q(day) + ' == ' + q(c) + '`').join(', ')} → **${idx >= 0 ? 'match' : 'no match'}**${idx >= 0 ? ' (stops at the first match)' : ''}.`)
      if (idx >= 0) r.print('p2', vars, 'weekday', 'Prints **weekday**, then leaves the switch.')
      else r.print('pd', vars, 'not a day', 'No case matched, so `default` runs: prints **not a day**.')
    }
    r.step('end', vars, '`main` returns; the program exits.')
    return r.steps
  },
}

const switchFall: FlowProgram = {
  title: 'switch with fallthrough',
  input: { name: 'n', kind: 'range', min: 0, max: 4, initial: '0' },
  code: (v) =>
    HEAD +
    `\tn := ${v}\n\tswitch n {\n\tcase 0:\n\t\tfmt.Println("n is 0")\n\t\tfallthrough\n\tcase 1:\n\t\tfmt.Println("case 1 body runs")\n\tcase 2:\n\t\tfmt.Println("n is 2")\n\tdefault:\n\t\tfmt.Println("something else")\n\t}\n\tfmt.Println("done")\n}\n`,
  width: 470,
  height: 600,
  nodes: [
    { id: 'start', kind: 'start', label: 'start', x: 130, y: 24 },
    { id: 'set', kind: 'proc', label: 'n := …', x: 130, y: 74, line: 6 },
    { id: 'sw', kind: 'proc', label: 'switch n', x: 130, y: 122, line: 7 },
    { id: 'c0', kind: 'dec', label: 'case 0', x: 130, y: 184, line: 8 },
    { id: 'b0', kind: 'io', label: 'Println("n is 0")', x: 320, y: 184, line: 9 },
    { id: 'ft', kind: 'proc', label: 'fallthrough', x: 320, y: 236, line: 10 },
    { id: 'c1', kind: 'dec', label: 'case 1', x: 130, y: 300, line: 11 },
    { id: 'b1', kind: 'io', label: 'Println("case 1 …")', x: 320, y: 300, line: 12 },
    { id: 'c2', kind: 'dec', label: 'case 2', x: 130, y: 384, line: 13 },
    { id: 'b2', kind: 'io', label: 'Println("n is 2")', x: 320, y: 384, line: 14 },
    { id: 'bd', kind: 'io', label: 'default: Println(…)', x: 130, y: 456, line: 16 },
    { id: 'done', kind: 'io', label: 'Println("done")', x: 130, y: 516, line: 18 },
    { id: 'end', kind: 'end', label: 'end', x: 130, y: 574 },
  ],
  edges: [
    { from: 'start', to: 'set' },
    { from: 'set', to: 'sw' },
    { from: 'sw', to: 'c0' },
    { from: 'c0', to: 'b0', label: 'match' },
    { from: 'c0', to: 'c1', label: 'no' },
    { from: 'b0', to: 'ft' },
    { from: 'ft', to: 'b1', label: 'no check!' },
    { from: 'c1', to: 'b1', label: 'match' },
    { from: 'c1', to: 'c2', label: 'no' },
    { from: 'c2', to: 'b2', label: 'match' },
    { from: 'c2', to: 'bd', label: 'no' },
    { from: 'b1', to: 'done', via: [[455, 300], [455, 516]] },
    { from: 'b2', to: 'done', via: [[455, 384], [455, 516]] },
    { from: 'bd', to: 'done' },
    { from: 'done', to: 'end' },
  ],
  trace: (v) => {
    const n = Number(v)
    const r = recorder()
    const vars: [string, string][] = [['n', String(n)]]
    r.step('start', [], 'The program starts in `main`.')
    r.step('set', vars, `\`n := ${n}\``)
    r.step('sw', vars, '`switch n` compares n with each case from top to bottom.')
    r.step('c0', vars, `\`${n} == 0\` → **${n === 0}**.`)
    if (n === 0) {
      r.print('b0', vars, 'n is 0', 'Prints **n is 0**.')
      r.step('ft', vars, '`fallthrough` jumps straight into the **next case body** — the `case 1` condition is **not checked** (n is 0, not 1!).')
      r.print('b1', vars, 'case 1 body runs', 'Prints **case 1 body runs**. No fallthrough here, so the switch ends.')
    } else {
      r.step('c1', vars, `\`${n} == 1\` → **${n === 1}**.`)
      if (n === 1) r.print('b1', vars, 'case 1 body runs', 'Prints **case 1 body runs**; the switch ends.')
      else {
        r.step('c2', vars, `\`${n} == 2\` → **${n === 2}**.`)
        if (n === 2) r.print('b2', vars, 'n is 2', 'Prints **n is 2**; the switch ends.')
        else r.print('bd', vars, 'something else', 'No case matched: `default` prints **something else**.')
      }
    }
    r.print('done', vars, 'done', 'Execution continues after the switch.')
    r.step('end', vars, '`main` returns; the program exits.')
    return r.steps
  },
}

const forClassic: FlowProgram = {
  title: 'for init; condition; post',
  input: { name: 'n', kind: 'range', min: 0, max: 10, initial: '4' },
  code: (v) => HEAD + `\tn := ${v}\n\tsum := 0\n\tfor i := 1; i <= n; i++ {\n\t\tsum += i\n\t}\n\tfmt.Println(sum)\n}\n`,
  width: 440,
  height: 420,
  nodes: [
    { id: 'start', kind: 'start', label: 'start', x: 160, y: 24 },
    { id: 'setn', kind: 'proc', label: 'n := …', x: 160, y: 72, line: 6 },
    { id: 'sum0', kind: 'proc', label: 'sum := 0', x: 160, y: 120, line: 7 },
    { id: 'init', kind: 'proc', label: 'i := 1  (init)', x: 160, y: 168, line: 8 },
    { id: 'cond', kind: 'dec', label: 'i <= n', x: 160, y: 236, line: 8 },
    { id: 'body', kind: 'proc', label: 'sum += i', x: 160, y: 310, line: 9 },
    { id: 'post', kind: 'proc', label: 'i++  (post)', x: 160, y: 370, line: 8 },
    { id: 'print', kind: 'io', label: 'Println(sum)', x: 350, y: 310, line: 11 },
    { id: 'end', kind: 'end', label: 'end', x: 350, y: 370 },
  ],
  edges: [
    { from: 'start', to: 'setn' },
    { from: 'setn', to: 'sum0' },
    { from: 'sum0', to: 'init' },
    { from: 'init', to: 'cond' },
    { from: 'cond', to: 'body', label: 'true' },
    { from: 'cond', to: 'print', label: 'false', via: [[350, 236]] },
    { from: 'body', to: 'post' },
    { from: 'post', to: 'cond', via: [[30, 370], [30, 236]], label: 'loop' },
    { from: 'print', to: 'end' },
  ],
  trace: (v) => {
    const n = Number(v)
    const r = recorder()
    r.step('start', [], 'The program starts in `main`.')
    r.step('setn', [['n', String(n)]], `\`n := ${n}\``)
    let sum = 0
    r.step('sum0', [['n', String(n)], ['sum', '0']], '`sum := 0`')
    let i = 1
    const vs = (): [string, string][] => [['n', String(n)], ['sum', String(sum)], ['i', String(i)]]
    r.step('init', vs(), 'The **init** statement runs once: `i := 1`. i exists only inside the loop.')
    for (;;) {
      const ok = i <= n
      r.step('cond', vs(), `Condition \`i <= n\` → ${i} <= ${n} is **${ok}**${ok ? ': run the body.' : ': the loop ends.'}`)
      if (!ok) break
      sum += i
      r.step('body', vs(), `\`sum += i\` → sum is now **${sum}**.`)
      i++
      r.step('post', vs(), `The **post** statement \`i++\` runs after each body: i is now ${i}. Back to the condition.`)
    }
    const end: [string, string][] = [['n', String(n)], ['sum', String(sum)]]
    r.print('print', end, String(sum), `Prints **${sum}**. (i is out of scope here.)`)
    r.step('end', end, '`main` returns; the program exits.')
    return r.steps
  },
}

const forWhile: FlowProgram = {
  title: 'for condition (a "while" loop)',
  input: { name: 'n', kind: 'range', min: 0, max: 100, initial: '37' },
  code: (v) => HEAD + `\tn := ${v}\n\tsteps := 0\n\tfor n > 1 {\n\t\tn /= 2\n\t\tsteps++\n\t}\n\tfmt.Println(n, steps)\n}\n`,
  width: 440,
  height: 380,
  nodes: [
    { id: 'start', kind: 'start', label: 'start', x: 160, y: 24 },
    { id: 'setn', kind: 'proc', label: 'n := …', x: 160, y: 72, line: 6 },
    { id: 'st0', kind: 'proc', label: 'steps := 0', x: 160, y: 120, line: 7 },
    { id: 'cond', kind: 'dec', label: 'n > 1', x: 160, y: 188, line: 8 },
    { id: 'half', kind: 'proc', label: 'n /= 2', x: 160, y: 262, line: 9 },
    { id: 'inc', kind: 'proc', label: 'steps++', x: 160, y: 322, line: 10 },
    { id: 'print', kind: 'io', label: 'Println(n, steps)', x: 345, y: 262, line: 12 },
    { id: 'end', kind: 'end', label: 'end', x: 345, y: 322 },
  ],
  edges: [
    { from: 'start', to: 'setn' },
    { from: 'setn', to: 'st0' },
    { from: 'st0', to: 'cond' },
    { from: 'cond', to: 'half', label: 'true' },
    { from: 'cond', to: 'print', label: 'false', via: [[345, 188]] },
    { from: 'half', to: 'inc' },
    { from: 'inc', to: 'cond', via: [[30, 322], [30, 188]], label: 'loop' },
    { from: 'print', to: 'end' },
  ],
  trace: (v) => {
    let n = Number(v)
    let steps = 0
    const r = recorder()
    const vs = (): [string, string][] => [['n', String(n)], ['steps', String(steps)]]
    r.step('start', [], 'The program starts in `main`.')
    r.step('setn', [['n', String(n)]], `\`n := ${n}\``)
    r.step('st0', vs(), '`steps := 0`')
    for (;;) {
      const ok = n > 1
      r.step('cond', vs(), `\`n > 1\` → ${n} > 1 is **${ok}**${ok ? '.' : ': the loop ends.'} Go has no \`while\` keyword — \`for condition\` is the while loop.`)
      if (!ok) break
      const before = n
      n = Math.trunc(n / 2)
      r.step('half', vs(), `\`n /= 2\` → ${before} / 2 = **${n}** (integer division drops the remainder).`)
      steps++
      r.step('inc', vs(), `\`steps++\` → steps = ${steps}. Back to the condition.`)
    }
    r.print('print', vs(), `${n} ${steps}`, `Prints **${n} ${steps}** (Println separates values with a space).`)
    r.step('end', vs(), '`main` returns; the program exits.')
    return r.steps
  },
}

const breakContinue: FlowProgram = {
  title: 'break and continue',
  input: { name: 'limit', kind: 'range', min: 0, max: 10, initial: '7' },
  code: (v) =>
    HEAD +
    `\tlimit := ${v}\n\tfor i := 1; i <= 10; i++ {\n\t\tif i%2 == 0 {\n\t\t\tcontinue\n\t\t}\n\t\tif i > limit {\n\t\t\tbreak\n\t\t}\n\t\tfmt.Println(i)\n\t}\n\tfmt.Println("done")\n}\n`,
  width: 520,
  height: 620,
  nodes: [
    { id: 'start', kind: 'start', label: 'start', x: 170, y: 24 },
    { id: 'lim', kind: 'proc', label: 'limit := …', x: 170, y: 72, line: 6 },
    { id: 'init', kind: 'proc', label: 'i := 1', x: 170, y: 120, line: 7 },
    { id: 'cond', kind: 'dec', label: 'i <= 10', x: 170, y: 186, line: 7 },
    { id: 'even', kind: 'dec', label: 'i%2 == 0', x: 170, y: 266, line: 8 },
    { id: 'cont', kind: 'proc', label: 'continue', x: 360, y: 266, line: 9 },
    { id: 'big', kind: 'dec', label: 'i > limit', x: 170, y: 346, line: 11 },
    { id: 'brk', kind: 'proc', label: 'break', x: 360, y: 346, line: 12 },
    { id: 'pr', kind: 'io', label: 'Println(i)', x: 170, y: 420, line: 14 },
    { id: 'post', kind: 'proc', label: 'i++', x: 170, y: 478, line: 7 },
    { id: 'done', kind: 'io', label: 'Println("done")', x: 360, y: 540, line: 16 },
    { id: 'end', kind: 'end', label: 'end', x: 360, y: 596 },
  ],
  edges: [
    { from: 'start', to: 'lim' },
    { from: 'lim', to: 'init' },
    { from: 'init', to: 'cond' },
    { from: 'cond', to: 'even', label: 'true' },
    { from: 'cond', to: 'done', label: 'false', via: [[500, 186], [500, 540]] },
    { from: 'even', to: 'cont', label: 'true' },
    { from: 'even', to: 'big', label: 'false' },
    { from: 'cont', to: 'post', via: [[460, 266], [460, 478]] },
    { from: 'big', to: 'brk', label: 'true' },
    { from: 'big', to: 'pr', label: 'false' },
    { from: 'brk', to: 'done' },
    { from: 'pr', to: 'post' },
    { from: 'post', to: 'cond', via: [[40, 478], [40, 186]], label: 'loop' },
    { from: 'done', to: 'end' },
  ],
  trace: (v) => {
    const limit = Number(v)
    const r = recorder()
    let i = 1
    const vs = (): [string, string][] => [['limit', String(limit)], ['i', String(i)]]
    r.step('start', [], 'The program starts in `main`.')
    r.step('lim', [['limit', String(limit)]], `\`limit := ${limit}\``)
    r.step('init', vs(), '`i := 1` (loop init).')
    for (;;) {
      const ok = i <= 10
      r.step('cond', vs(), `\`i <= 10\` → **${ok}**${ok ? '' : ': the loop ends normally.'}`)
      if (!ok) break
      const even = i % 2 === 0
      r.step('even', vs(), `\`i%2 == 0\` → ${i} % 2 = ${i % 2} → **${even}**.`)
      if (even) {
        r.step('cont', vs(), '`continue` skips the rest of the body and jumps to the **post** statement `i++`.')
        i++
        r.step('post', vs(), `\`i++\` → i = ${i}.`)
        continue
      }
      const big = i > limit
      r.step('big', vs(), `\`i > limit\` → ${i} > ${limit} is **${big}**.`)
      if (big) {
        r.step('brk', vs(), '`break` leaves the loop immediately — no post statement, no more iterations.')
        break
      }
      r.print('pr', vs(), String(i), `Prints **${i}**.`)
      i++
      r.step('post', vs(), `\`i++\` → i = ${i}.`)
    }
    r.print('done', [['limit', String(limit)]], 'done', 'After the loop: prints **done**. (i is out of scope.)')
    r.step('end', [['limit', String(limit)]], '`main` returns; the program exits.')
    return r.steps
  },
}

export const PROGRAMS: Record<FlowProgramId, FlowProgram> = {
  'if-else': ifElse,
  switch: switchDay,
  'switch-fallthrough': switchFall,
  'for-classic': forClassic,
  'for-while': forWhile,
  'break-continue': breakContinue,
}

/** All input values for exhaustive verification. */
export function allInputs(p: FlowProgram): string[] {
  if (p.input.kind === 'select') return p.input.options!
  const out: string[] = []
  for (let v = p.input.min!; v <= p.input.max!; v++) out.push(String(v))
  return out
}
