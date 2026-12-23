/**
 * Concurrency scenarios: real Go source (compiles, vet-clean; see
 * verify-go.ts) + an equivalent program for the simulator in sim.ts.
 * Every simulator instruction points at the source line it models.
 */
import type { ConcurrencyScenario } from '../../types/viz.ts'
import { STRUCT0, type Env, type Instr, type ProgramDef, type Snapshot, type Val } from './sim.ts'

export interface Params {
  workers: number
  buffer: number
  /** scenario-specific toggle (e.g. "apply the WaitGroup fix") */
  fix: boolean
}

export interface Range {
  label: string
  min: number
  max: number
  def: number
}

export interface Built {
  source: string
  prog: ProgramDef
  /** Optional verdict on the final snapshot (e.g. lost updates). */
  check?: (final: Snapshot) => { ok: boolean; text: string }
}

export interface ScenarioDef {
  id: Exclude<ConcurrencyScenario, 'scheduler'>
  title: string
  /** Short explanation paragraphs. `code` in backticks is rendered as code. */
  explain: string[]
  workers?: Range
  buffer?: Range
  toggle?: { label: string; def: boolean }
  /** Default seed: chosen so the default run shows the lesson clearly. */
  seed: number
  build: (p: Params) => Built
}

/** Line lookup: first line (1-based) whose trimmed text starts with `needle` (nth match). */
function lines(src: string) {
  const ls = src.split('\n').map((l) => l.trim())
  return (needle: string, nth = 1) => {
    let seen = 0
    for (let i = 0; i < ls.length; i++) {
      if (ls[i].startsWith(needle) && ++seen === nth) return i + 1
    }
    throw new Error(`source line not found: ${JSON.stringify(needle)} #${nth}`)
  }
}

let uid = 0
/** for i := from; i <= to; i++ { body } (no tick for the loop header itself) */
function forLoop(i: string, from: number, to: number | ((e: Env) => number), body: Instr[]): Instr[] {
  const id = ++uid
  const top = `for${id}`
  const end = `end${id}`
  return [
    { op: 'set', local: i, val: from },
    { op: 'label', name: top },
    { op: 'if', cond: (e) => (e[i] as number) > (typeof to === 'function' ? to(e) : to), to: end },
    ...body,
    { op: 'set', local: i, val: (e) => (e[i] as number) + 1 },
    { op: 'jmp', to: top },
    { op: 'label', name: end },
  ]
}
/** for v := range ch { body } */
function rangeLoop(ch: string | ((e: Env) => string), v: string, line: number, body: Instr[]): Instr[] {
  const id = ++uid
  const top = `range${id}`
  const end = `rend${id}`
  return [
    { op: 'label', name: top },
    { op: 'recv', ch, into: v, okInto: `__ok${id}`, line },
    { op: 'if', cond: (e) => e[`__ok${id}`] === false, to: end },
    ...body,
    { op: 'jmp', to: top },
    { op: 'label', name: end },
  ]
}
const s = (e: Env, k: string) => String(e[k] as Val)
const n = (e: Env, k: string) => e[k] as number

// ---------------------------------------------------------------------------

const goroutines: ScenarioDef = {
  id: 'goroutines',
  title: 'Goroutines: main returning ends the program',
  explain: [
    'A `go` statement starts a goroutine and returns immediately; it does not wait for it.',
    'When `main` returns, the program exits and every other goroutine is stopped mid-flight; nothing waits for them. Without the fix, the workers usually never get to print "done".',
    'The fix: a `sync.WaitGroup`. `wg.Add(1)` before each `go`, `defer wg.Done()` in the worker, and `wg.Wait()` in main blocks until the counter is back to 0.',
  ],
  workers: { label: 'workers', min: 1, max: 5, def: 3 },
  toggle: { label: 'WaitGroup fix', def: false },
  seed: 6,
  build: ({ workers: N, fix }) => {
    const source = fix
      ? `package main

import (
	"fmt"
	"sync"
	"time"
)

func worker(id int, wg *sync.WaitGroup) {
	defer wg.Done()
	fmt.Println("worker", id, "starting")
	time.Sleep(10 * time.Millisecond) // simulate work
	fmt.Println("worker", id, "done")
}

func main() {
	var wg sync.WaitGroup
	for i := 1; i <= ${N}; i++ {
		wg.Add(1)
		go worker(i, &wg)
	}
	wg.Wait() // block until every worker called Done
	fmt.Println("main: all workers done")
}
`
      : `package main

import (
	"fmt"
	"time"
)

func worker(id int) {
	fmt.Println("worker", id, "starting")
	time.Sleep(10 * time.Millisecond) // simulate work
	fmt.Println("worker", id, "done")
}

func main() {
	for i := 1; i <= ${N}; i++ {
		go worker(i)
	}
	fmt.Println("main: returning")
}
`
    const L = lines(source)
    const worker: Instr[] = [
      { op: 'print', text: (e) => `worker ${s(e, 'id')} starting`, line: L('fmt.Println("worker", id, "starting")') },
      { op: 'sleep', n: 3, line: L('time.Sleep') },
      { op: 'print', text: (e) => `worker ${s(e, 'id')} done`, line: L('fmt.Println("worker", id, "done")') },
      ...(fix ? [{ op: 'wgDone', wg: 'wg', line: L('defer wg.Done()') } as Instr] : []),
    ]
    const main: Instr[] = [
      ...forLoop('i', 1, N, [
        ...(fix ? [{ op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)') } as Instr] : []),
        { op: 'go', proc: 'worker', args: (e) => ({ id: e.i }), name: (e) => `worker(${s(e, 'i')})`, line: L('go worker') },
      ]),
      ...(fix ? [{ op: 'wgWait', wg: 'wg', line: L('wg.Wait()') } as Instr] : []),
      { op: 'print', text: fix ? 'main: all workers done' : 'main: returning', line: L('fmt.Println("main') },
    ]
    return {
      source,
      prog: { procs: { main, worker }, main: 'main', wgs: fix ? ['wg'] : [] },
      check: (f) => {
        const done = f.output.filter((o) => o.endsWith(' done') && o.startsWith('worker')).length
        return done === N
          ? { ok: true, text: `All ${N} workers finished before the program exited.` }
          : { ok: false, text: `Only ${done} of ${N} workers printed "done": the rest were killed when main returned.` }
      },
    }
  },
}

const unbuffered: ScenarioDef = {
  id: 'unbuffered',
  title: 'Unbuffered channel: a rendezvous',
  explain: [
    'An unbuffered channel has no storage. A send blocks until another goroutine is ready to receive, and a receive blocks until a sender is ready. The value passes hand to hand.',
    'Here main is busy (sleeping) when G2 sends, so G2 blocks on `ch <- 42` until main reaches `<-ch`. Only then do both continue.',
  ],
  seed: 1,
  build: () => {
    const source = `package main

import (
	"fmt"
	"time"
)

func main() {
	ch := make(chan int) // unbuffered
	done := make(chan bool)

	go func() {
		fmt.Println("G2: sending 42")
		ch <- 42 // blocks until main receives
		fmt.Println("G2: send completed")
		done <- true
	}()

	time.Sleep(50 * time.Millisecond) // main is busy; G2 must wait
	fmt.Println("main: ready to receive")
	v := <-ch
	fmt.Println("main: got", v)
	<-done
}
`
    const L = lines(source)
    const g2: Instr[] = [
      { op: 'print', text: 'G2: sending 42', line: L('fmt.Println("G2: sending') },
      { op: 'send', ch: 'ch', val: 42, line: L('ch <- 42') },
      { op: 'print', text: 'G2: send completed', line: L('fmt.Println("G2: send completed') },
      { op: 'send', ch: 'done', val: true, line: L('done <- true') },
    ]
    const main: Instr[] = [
      { op: 'make', ch: 'ch', line: L('ch := make') },
      { op: 'make', ch: 'done', line: L('done := make') },
      { op: 'go', proc: 'g2', name: 'func1', line: L('go func()') },
      { op: 'sleep', n: 5, line: L('time.Sleep') },
      { op: 'print', text: 'main: ready to receive', line: L('fmt.Println("main: ready') },
      { op: 'recv', ch: 'ch', into: 'v', line: L('v := <-ch') },
      { op: 'print', text: (e) => `main: got ${s(e, 'v')}`, line: L('fmt.Println("main: got"') },
      { op: 'recv', ch: 'done', line: L('<-done') },
    ]
    return {
      source,
      prog: {
        procs: { main, g2 },
        main: 'main',
        chans: [
          { name: 'ch', cap: 0, zero: 0 },
          { name: 'done', cap: 0, zero: false },
        ],
      },
    }
  },
}

const buffered: ScenarioDef = {
  id: 'buffered',
  title: 'Buffered channel: a queue with a capacity',
  explain: [
    'A buffered channel holds up to `cap` values. A send only blocks when the buffer is full; a receive only blocks when it is empty.',
    'The consumer (main) is slow at first, so the producer fills the buffer and blocks on a full channel. Then the producer takes a break, main drains the buffer and blocks on an empty channel.',
    'Change the buffer size to see how much the producer can run ahead.',
  ],
  buffer: { label: 'buffer', min: 1, max: 5, def: 2 },
  seed: 1,
  build: ({ buffer: B }) => {
    const source = `package main

import (
	"fmt"
	"time"
)

func producer(ch chan<- int) {
	for i := 1; i <= 6; i++ {
		if i == 4 {
			time.Sleep(100 * time.Millisecond) // producer takes a break
		}
		fmt.Println("sending", i)
		ch <- i
	}
}

func main() {
	ch := make(chan int, ${B})
	go producer(ch)
	for i := 1; i <= 6; i++ {
		time.Sleep(20 * time.Millisecond) // slow consumer
		fmt.Println("received", <-ch)
	}
}
`
    const L = lines(source)
    const producer: Instr[] = forLoop('i', 1, 6, [
      { op: 'if', cond: (e) => e.i !== 4, to: 'nobreak' },
      { op: 'sleep', n: 10, line: L('time.Sleep(100') },
      { op: 'label', name: 'nobreak' },
      { op: 'print', text: (e) => `sending ${s(e, 'i')}`, line: L('fmt.Println("sending"') },
      { op: 'send', ch: 'ch', val: (e) => e.i, line: L('ch <- i') },
    ])
    const main: Instr[] = [
      { op: 'make', ch: 'ch', line: L('ch := make') },
      { op: 'go', proc: 'producer', name: 'producer', line: L('go producer') },
      ...forLoop('i', 1, 6, [
        { op: 'sleep', n: 2, line: L('time.Sleep(20') },
        { op: 'recv', ch: 'ch', into: 'v', line: L('fmt.Println("received"') },
        { op: 'print', text: (e) => `received ${s(e, 'v')}`, line: L('fmt.Println("received"') },
      ]),
    ]
    return { source, prog: { procs: { main, producer }, main: 'main', chans: [{ name: 'ch', cap: B, zero: 0 }] } }
  },
}

const closeRange: ScenarioDef = {
  id: 'close-range',
  title: 'close and range',
  explain: [
    '`close(ch)` means "no more values will be sent". Values already in the channel can still be received.',
    '`for v := range ch` receives until the channel is closed AND drained, then the loop ends.',
    'A receive from a closed channel never blocks: it returns the zero value and `ok == false`.',
    'Sending on a closed channel panics: `panic: send on closed channel`. Only the sender should close, and only once.',
  ],
  buffer: { label: 'buffer', min: 0, max: 3, def: 0 },
  seed: 1,
  build: ({ buffer: B }) => {
    const source = `package main

import "fmt"

func main() {
	ch := make(chan int${B ? `, ${B}` : ''})
	go func() {
		for i := 1; i <= 3; i++ {
			ch <- i
		}
		close(ch) // no more values
	}()

	for v := range ch { // ends when ch is closed and drained
		fmt.Println("got", v)
	}

	v, ok := <-ch
	fmt.Println("after close:", v, ok)

	ch <- 4 // panic: send on closed channel
}
`
    const L = lines(source)
    const sender: Instr[] = [
      ...forLoop('i', 1, 3, [{ op: 'send', ch: 'ch', val: (e) => e.i, line: L('ch <- i') }]),
      { op: 'close', ch: 'ch', line: L('close(ch)') },
    ]
    const main: Instr[] = [
      { op: 'make', ch: 'ch', line: L('ch := make') },
      { op: 'go', proc: 'sender', name: 'func1 (sender)', line: L('go func()') },
      ...rangeLoop('ch', 'v', L('for v := range ch'), [
        { op: 'print', text: (e) => `got ${s(e, 'v')}`, line: L('fmt.Println("got"') },
      ]),
      { op: 'recv', ch: 'ch', into: 'v', okInto: 'ok', line: L('v, ok := <-ch') },
      { op: 'print', text: (e) => `after close: ${s(e, 'v')} ${s(e, 'ok')}`, line: L('fmt.Println("after close:"') },
      { op: 'send', ch: 'ch', val: 4, line: L('ch <- 4') },
    ]
    return { source, prog: { procs: { main, sender }, main: 'main', chans: [{ name: 'ch', cap: B, zero: 0 }] } }
  },
}

const select: ScenarioDef = {
  id: 'select',
  title: 'select: wait on several channels',
  explain: [
    '`select` blocks until one of its cases can proceed. If several are ready at once, Go picks one uniformly at random; there is no priority by order. Reshuffle the seed to see different choices.',
    'With a `default` case, `select` never blocks: if nothing is ready right now it takes `default`.',
    '`time.After(d)` returns a channel that receives after `d`; as a case it gives the `select` a timeout. Each loop iteration creates a new timer.',
  ],
  seed: 3,
  build: () => {
    const source = `package main

import (
	"fmt"
	"time"
)

func main() {
	a := make(chan string)
	b := make(chan string)
	go func() {
		for i := 1; i <= 2; i++ {
			a <- fmt.Sprint("a", i)
		}
	}()
	go func() {
		for i := 1; i <= 2; i++ {
			b <- fmt.Sprint("b", i)
		}
	}()

	select { // with default: never blocks
	case v := <-a:
		fmt.Println("early", v)
	default:
		fmt.Println("nothing ready yet")
	}

	for {
		select {
		case v := <-a:
			fmt.Println("got", v)
		case v := <-b:
			fmt.Println("got", v)
		case <-time.After(50 * time.Millisecond):
			fmt.Println("timeout: nothing for 50ms")
			return
		}
	}
}
`
    const L = lines(source)
    const prod = (ch: string): Instr[] =>
      forLoop('i', 1, 2, [{ op: 'send', ch, val: (e) => `${ch}${s(e, 'i')}`, line: L(`${ch} <- fmt.Sprint`) }])
    const main: Instr[] = [
      { op: 'make', ch: 'a', line: L('a := make') },
      { op: 'make', ch: 'b', line: L('b := make') },
      { op: 'go', proc: 'pa', name: 'func1 (sends on a)', line: L('go func()', 1) },
      { op: 'go', proc: 'pb', name: 'func2 (sends on b)', line: L('go func()', 2) },
      { op: 'select', cases: [{ kind: 'recv', ch: 'a', into: 'v', to: 'early' }], dflt: 'none', line: L('select {', 1) },
      { op: 'label', name: 'early' },
      { op: 'print', text: (e) => `early ${s(e, 'v')}`, line: L('fmt.Println("early"') },
      { op: 'jmp', to: 'loop' },
      { op: 'label', name: 'none' },
      { op: 'print', text: 'nothing ready yet', line: L('fmt.Println("nothing') },
      { op: 'label', name: 'loop' },
      {
        op: 'select',
        cases: [
          { kind: 'recv', ch: 'a', into: 'v', to: 'ga' },
          { kind: 'recv', ch: 'b', into: 'v', to: 'gb' },
          { kind: 'after', n: 5, to: 'to' },
        ],
        line: L('select {', 2),
      },
      { op: 'label', name: 'ga' },
      { op: 'print', text: (e) => `got ${s(e, 'v')}`, line: L('fmt.Println("got"', 1) },
      { op: 'jmp', to: 'loop' },
      { op: 'label', name: 'gb' },
      { op: 'print', text: (e) => `got ${s(e, 'v')}`, line: L('fmt.Println("got"', 2) },
      { op: 'jmp', to: 'loop' },
      { op: 'label', name: 'to' },
      { op: 'print', text: 'timeout: nothing for 50ms', line: L('fmt.Println("timeout') },
      { op: 'return', line: L('return') },
    ]
    return {
      source,
      prog: {
        procs: { main, pa: prod('a'), pb: prod('b') },
        main: 'main',
        chans: [
          { name: 'a', cap: 0, zero: '' },
          { name: 'b', cap: 0, zero: '' },
        ],
      },
    }
  },
}

const K = 3
function counterScenario(withMutex: boolean): (p: Params) => Built {
  return ({ workers: N }) => {
    const source = withMutex
      ? `package main

import (
	"fmt"
	"sync"
)

var (
	counter int
	mu      sync.Mutex // guards counter
)

func main() {
	var wg sync.WaitGroup
	for g := 0; g < ${N}; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < ${K}; i++ {
				mu.Lock()
				counter++ // only one goroutine at a time
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	fmt.Println("counter =", counter, "(expected ${N * K})")
}
`
      : `package main

import (
	"fmt"
	"sync"
)

var counter int

func main() {
	var wg sync.WaitGroup
	for g := 0; g < ${N}; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < ${K}; i++ {
				counter++ // DATA RACE: load, add, store
			}
		}()
	}
	wg.Wait()
	fmt.Println("counter =", counter, "(expected ${N * K})")
}
`
    const L = lines(source)
    const inc: Instr[] = [
      { op: 'load', v: 'counter', into: 'tmp', line: L('counter++') },
      { op: 'store', v: 'counter', val: (e) => n(e, 'tmp') + 1, line: L('counter++') },
    ]
    const body: Instr[] = [
      ...forLoop('i', 1, K, withMutex ? [{ op: 'lock', m: 'mu', line: L('mu.Lock()') }, ...inc, { op: 'unlock', m: 'mu', line: L('mu.Unlock()') }] : inc),
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()') },
    ]
    const main: Instr[] = [
      ...forLoop('g', 1, N, [
        { op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)') },
        { op: 'go', proc: 'inc', name: (e) => `func1 (g=${n(e, 'g') - 1})`, line: L('go func()') },
      ]),
      { op: 'wgWait', wg: 'wg', line: L('wg.Wait()') },
      { op: 'print', text: () => '', line: L('fmt.Println("counter') },
    ]
    // print needs the shared var: patch with a load first
    main.splice(main.length - 1, 1,
      { op: 'load', v: 'counter', into: 'c', line: L('fmt.Println("counter') },
      { op: 'print', text: (e) => `counter = ${s(e, 'c')} (expected ${N * K})`, line: L('fmt.Println("counter') },
    )
    return {
      source,
      prog: {
        procs: { main, inc: body },
        main: 'main',
        wgs: ['wg'],
        mutexes: withMutex ? ['mu'] : [],
        sticky: 0.55,
        vars: [{ name: 'counter', val: 0 }],
      },
      check: (f) => {
        const c = f.vars.find((v) => v.name === 'counter')!.val as number
        const exp = N * K
        return c === exp
          ? { ok: true, text: `counter = ${c}, expected ${exp}: no updates lost${withMutex ? '' : ' this time (luck, not correctness)'}.` }
          : { ok: false, text: `counter = ${c}, expected ${exp}: ${exp - c} update${exp - c === 1 ? '' : 's'} lost.` }
      },
    }
  }
}

const race: ScenarioDef = {
  id: 'race',
  title: 'Data race: lost updates on counter++',
  explain: [
    '`counter++` is not one step. It is a load (read counter), an add, and a store (write it back). Here each goroutine does `tmp := counter` then `counter = tmp + 1` as two separate steps.',
    'If two goroutines load the same value before either stores, one increment overwrites the other: an update is lost, and the final count is below the expected total.',
    'This is a data race: two goroutines access the same variable concurrently and at least one writes, with no synchronization. The Go memory model gives racy programs no guarantees, so results can be wrong in ways beyond lost updates. `go run -race` / `go test -race` detects it at run time (it needs cgo). Reshuffle a few seeds: sometimes the count is right by luck.',
    'In a real run with only a few increments, the goroutines rarely overlap, so you will usually see the right total anyway; with many increments lost updates become common. Either way the program is wrong: a correct answer does not mean there is no race.',
  ],
  workers: { label: 'goroutines', min: 2, max: 5, def: 3 },
  seed: 1,
  build: counterScenario(false),
}

const mutex: ScenarioDef = {
  id: 'mutex',
  title: 'sync.Mutex: one goroutine in the critical section',
  explain: [
    'The same counter, now guarded by `mu`. `mu.Lock()` blocks while another goroutine holds the lock, so the load and store of `counter++` can never interleave with another goroutine\'s.',
    'The result is always the expected total, for every seed. Always `Unlock` (often with `defer mu.Unlock()`), and keep the critical section small.',
  ],
  workers: { label: 'goroutines', min: 2, max: 5, def: 3 },
  seed: 1,
  build: counterScenario(true),
}

const deadlock: ScenarioDef = {
  id: 'deadlock',
  title: 'Deadlock: all goroutines are asleep',
  explain: [
    'Each worker sends its result on an unbuffered channel, but main only starts receiving after `wg.Wait()`. The workers wait for a receiver, main waits for the workers: nobody can proceed.',
    'When every goroutine is blocked and no timer can wake one up, the runtime stops the program with `fatal error: all goroutines are asleep - deadlock!` and lists what each goroutine was waiting on. (The detector only fires when ALL goroutines are stuck; a partial deadlock just hangs or leaks.)',
    'The fix: wait and close in a separate goroutine so main can receive while the workers send.',
  ],
  workers: { label: 'workers', min: 1, max: 4, def: 2 },
  toggle: { label: 'apply fix', def: false },
  seed: 1,
  build: ({ workers: N, fix }) => {
    const source = `package main

import (
	"fmt"
	"sync"
)

func main() {
	results := make(chan int)
	var wg sync.WaitGroup
	for i := 1; i <= ${N}; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- i * i // needs a receiver
		}()
	}
${
  fix
    ? `	go func() {
		wg.Wait() // waits in its own goroutine
		close(results)
	}()
`
    : `	wg.Wait() // BUG: waits for workers that wait for us
	close(results)
`
}
	for r := range results {
		fmt.Println(r)
	}
}
`
    const L = lines(source)
    const worker: Instr[] = [
      { op: 'send', ch: 'results', val: (e) => n(e, 'i') * n(e, 'i'), line: L('results <- i * i') },
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()') },
    ]
    const closer: Instr[] = [
      { op: 'wgWait', wg: 'wg', line: L('wg.Wait()') },
      { op: 'close', ch: 'results', line: L('close(results)') },
    ]
    const main: Instr[] = [
      { op: 'make', ch: 'results', line: L('results := make') },
      ...forLoop('i', 1, N, [
        { op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)') },
        { op: 'go', proc: 'worker', args: (e) => ({ i: e.i }), name: (e) => `func1 (i=${s(e, 'i')})`, line: L('go func()') },
      ]),
      ...(fix ? [{ op: 'go', proc: 'closer', name: 'func2 (closer)', line: L('go func()', 2) } as Instr] : closer),
      ...rangeLoop('results', 'r', L('for r := range results'), [
        { op: 'print', text: (e) => s(e, 'r'), line: L('fmt.Println(r)') },
      ]),
    ]
    return {
      source,
      prog: { procs: { main, worker, closer }, main: 'main', wgs: ['wg'], chans: [{ name: 'results', cap: 0, zero: 0 }] },
    }
  },
}

const workerPool: ScenarioDef = {
  id: 'worker-pool',
  title: 'Worker pool',
  explain: [
    'A fixed number of workers share one `jobs` channel. Each job is received by exactly one worker, so work spreads across them automatically.',
    'main sends all jobs, then `close(jobs)` so the workers\' `range` loops end. A separate goroutine waits for all workers (`wg.Wait()`) and then closes `results`, which ends main\'s `range results`.',
    '`results` is buffered for all jobs, so workers never block on it. Try 1 worker vs many and a small `jobs` buffer.',
  ],
  workers: { label: 'workers', min: 1, max: 5, def: 3 },
  buffer: { label: 'jobs buffer', min: 0, max: 5, def: 2 },
  seed: 1,
  build: ({ workers: N, buffer: B }) => {
    const J = 5
    const source = `package main

import (
	"fmt"
	"sync"
)

func process(j int) int {
	return j * j // pretend this is expensive
}

func worker(id int, jobs <-chan int, results chan<- int, wg *sync.WaitGroup) {
	defer wg.Done()
	for j := range jobs {
		r := process(j)
		fmt.Println("worker", id, "finished job", j)
		results <- r
	}
}

func main() {
	const numJobs = ${J}
	jobs := make(chan int${B ? `, ${B}` : ''})
	results := make(chan int, numJobs)
	var wg sync.WaitGroup

	for w := 1; w <= ${N}; w++ {
		wg.Add(1)
		go worker(w, jobs, results, &wg)
	}
	for j := 1; j <= numJobs; j++ {
		jobs <- j
	}
	close(jobs) // workers' range loops end after the last job

	go func() {
		wg.Wait()      // all workers returned...
		close(results) // ...so nobody can send: safe to close
	}()

	sum := 0
	for r := range results {
		sum += r
	}
	fmt.Println("sum of squares:", sum)
}
`
    const L = lines(source)
    const worker: Instr[] = [
      ...rangeLoop('jobs', 'j', L('for j := range jobs'), [
        { op: 'work', n: (e) => 1 + Math.ceil(n(e, 'j') / 2), what: 'process(j)', line: L('r := process(j)') },
        { op: 'set', local: 'r', val: (e) => n(e, 'j') * n(e, 'j') },
        { op: 'print', text: (e) => `worker ${s(e, 'id')} finished job ${s(e, 'j')}`, line: L('fmt.Println("worker"') },
        { op: 'send', ch: 'results', val: (e) => e.r, line: L('results <- r') },
      ]),
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()') },
    ]
    const closer: Instr[] = [
      { op: 'wgWait', wg: 'wg', line: L('wg.Wait()') },
      { op: 'close', ch: 'results', line: L('close(results)') },
    ]
    const main: Instr[] = [
      { op: 'make', ch: 'jobs', line: L('jobs := make') },
      { op: 'make', ch: 'results', line: L('results := make') },
      ...forLoop('w', 1, N, [
        { op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)') },
        { op: 'go', proc: 'worker', args: (e) => ({ id: e.w }), name: (e) => `worker(${s(e, 'w')})`, line: L('go worker') },
      ]),
      ...forLoop('j', 1, J, [{ op: 'send', ch: 'jobs', val: (e) => e.j, line: L('jobs <- j') }]),
      { op: 'close', ch: 'jobs', line: L('close(jobs)') },
      { op: 'go', proc: 'closer', name: 'func1 (closer)', line: L('go func()') },
      { op: 'set', local: 'sum', val: 0 },
      ...rangeLoop('results', 'r', L('for r := range results'), [{ op: 'set', local: 'sum', val: (e) => n(e, 'sum') + n(e, 'r') }]),
      { op: 'print', text: (e) => `sum of squares: ${s(e, 'sum')}`, line: L('fmt.Println("sum') },
    ]
    return {
      source,
      prog: {
        procs: { main, worker, closer },
        main: 'main',
        wgs: ['wg'],
        chans: [
          { name: 'jobs', cap: B, zero: 0 },
          { name: 'results', cap: J, zero: 0 },
        ],
      },
    }
  },
}

const pipeline: ScenarioDef = {
  id: 'pipeline',
  title: 'Pipeline: gen → sq → print',
  explain: [
    'Each stage is a goroutine connected to the next by a channel: `gen` emits numbers, `sq` squares them, main prints.',
    'Stages run concurrently: while main prints one value, `sq` can already be squaring the next. Unbuffered channels make each stage wait for its neighbour, which keeps the pipeline in lock-step.',
    'Each stage closes its output when its input is exhausted, so the `range` loops downstream end in turn.',
  ],
  seed: 1,
  build: () => {
    const source = `package main

import "fmt"

func gen(nums ...int) <-chan int {
	out := make(chan int)
	go func() {
		for _, n := range nums {
			out <- n
		}
		close(out)
	}()
	return out
}

func sq(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		for n := range in {
			out <- n * n
		}
		close(out)
	}()
	return out
}

func main() {
	for v := range sq(gen(1, 2, 3, 4)) {
		fmt.Println(v)
	}
}
`
    const L = lines(source)
    const gen: Instr[] = [
      ...forLoop('k', 1, 4, [{ op: 'send', ch: 'gen.out', val: (e) => e.k, line: L('out <- n', 1) }]),
      { op: 'close', ch: 'gen.out', line: L('close(out)', 1) },
    ]
    const sq: Instr[] = [
      ...rangeLoop('gen.out', 'n', L('for n := range in'), [
        { op: 'work', n: 1, what: 'n * n', line: L('out <- n * n') },
        { op: 'send', ch: 'sq.out', val: (e) => n(e, 'n') * n(e, 'n'), line: L('out <- n * n') },
      ]),
      { op: 'close', ch: 'sq.out', line: L('close(out)', 2) },
    ]
    const main: Instr[] = [
      { op: 'make', ch: 'gen.out', line: L('out := make', 1) },
      { op: 'go', proc: 'gen', name: 'gen.func1', line: L('go func()', 1) },
      { op: 'make', ch: 'sq.out', line: L('out := make', 2) },
      { op: 'go', proc: 'sq', name: 'sq.func1', line: L('go func()', 2) },
      ...rangeLoop('sq.out', 'v', L('for v := range sq'), [{ op: 'print', text: (e) => s(e, 'v'), line: L('fmt.Println(v)') }]),
    ]
    return {
      source,
      prog: {
        procs: { main, gen, sq },
        main: 'main',
        chans: [
          { name: 'gen.out', cap: 0, zero: 0 },
          { name: 'sq.out', cap: 0, zero: 0 },
        ],
      },
    }
  },
}

const LETTERS = 'ABCDEF'
const fanIn: ScenarioDef = {
  id: 'fan-in',
  title: 'Fan-in: merge several producers',
  explain: [
    '`merge` starts one forwarding goroutine per input channel; each copies values into a single `out` channel. Whoever has a value first gets to send it, so output order depends on timing.',
    'A WaitGroup counts the forwarders; one extra goroutine waits for them and closes `out`, which ends main\'s `range`. Each producer closes its own channel via `defer close(out)`.',
  ],
  workers: { label: 'producers', min: 2, max: 4, def: 3 },
  seed: 1,
  build: ({ workers: N }) => {
    const prods = Array.from({ length: N }, (_, i) => ({ name: LETTERS[i], delay: (N - i) * 10 }))
    const source = `package main

import (
	"fmt"
	"sync"
	"time"
)

func producer(name string, n int, delay time.Duration) <-chan string {
	out := make(chan string)
	go func() {
		defer close(out)
		for i := 1; i <= n; i++ {
			time.Sleep(delay)
			out <- fmt.Sprintf("%s#%d", name, i)
		}
	}()
	return out
}

func merge(chans ...<-chan string) <-chan string {
	out := make(chan string)
	var wg sync.WaitGroup
	wg.Add(len(chans))
	for _, c := range chans {
		go func() {
			defer wg.Done()
			for v := range c {
				out <- v
			}
		}()
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	return out
}

func main() {
	merged := merge(
${prods.map((p) => `\t\tproducer("${p.name}", 2, ${p.delay}*time.Millisecond),`).join('\n')}
	)
	for v := range merged {
		fmt.Println(v)
	}
}
`
    const L = lines(source)
    const prod: Instr[] = [
      ...forLoop('i', 1, 2, [
        { op: 'sleep', n: (e) => n(e, 'delay'), line: L('time.Sleep(delay)') },
        { op: 'send', ch: (e) => `out ${s(e, 'name')}`, val: (e) => `${s(e, 'name')}#${s(e, 'i')}`, line: L('out <- fmt.Sprintf') },
      ]),
      { op: 'close', ch: (e) => `out ${s(e, 'name')}`, line: L('defer close(out)') },
    ]
    const fwd: Instr[] = [
      ...rangeLoop((e) => `out ${s(e, 'name')}`, 'v', L('for v := range c'), [{ op: 'send', ch: 'merged', val: (e) => e.v, line: L('out <- v') }]),
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()') },
    ]
    const closer: Instr[] = [
      { op: 'wgWait', wg: 'wg', line: L('wg.Wait()') },
      { op: 'close', ch: 'merged', line: L('close(out)') },
    ]
    const main: Instr[] = [
      ...prods.flatMap((p): Instr[] => [
        { op: 'make', ch: `out ${p.name}`, line: L('out := make', 1) },
        {
          op: 'go',
          proc: 'prod',
          args: { name: p.name, delay: Math.round(p.delay / 10) + 1 },
          name: `producer ${p.name}`,
          line: L('go func()', 1),
        },
      ]),
      { op: 'make', ch: 'merged', line: L('out := make', 2) },
      { op: 'wgAdd', wg: 'wg', n: N, line: L('wg.Add(len(chans))') },
      ...prods.map((p): Instr => ({ op: 'go', proc: 'fwd', args: { name: p.name }, name: `forward ${p.name}`, line: L('go func()', 2) })),
      { op: 'go', proc: 'closer', name: 'closer', line: L('go func()', 3) },
      ...rangeLoop('merged', 'v', L('for v := range merged'), [{ op: 'print', text: (e) => s(e, 'v'), line: L('fmt.Println(v)') }]),
    ]
    return {
      source,
      prog: {
        procs: { main, prod, fwd, closer },
        main: 'main',
        wgs: ['wg'],
        chans: [...prods.map((p) => ({ name: `out ${p.name}`, cap: 0, zero: '' as Val })), { name: 'merged', cap: 0, zero: '' }],
      },
    }
  },
}

// ---------------------------------------------------------------------------
// sync.RWMutex, pipeline cancellation, done-channel broadcast

const rwmutex: ScenarioDef = {
  id: 'rwmutex',
  title: 'sync.RWMutex: many readers or one writer',
  explain: [
    '`Get` takes the read lock (`RLock`), `Set` takes the write lock (`Lock`). Any number of readers may hold the read lock at the same time; watch several readers sit inside `Get` together in the Shared state panel.',
    'The writer\'s `Lock` waits until every reader has called `RUnlock`. While it waits, a reader that calls `RLock` again is blocked too, even though only readers hold the lock: this **writer preference** keeps a steady stream of readers from starving the writer. It is also why a goroutine must never `RLock` twice (recursive read locking can deadlock).',
    'When the writer calls `Unlock`, all the readers that queued behind it get the read lock together. Tick the comparison box to use a plain `sync.Mutex`: the readers then take turns, and the run takes longer.',
  ],
  workers: { label: 'readers', min: 2, max: 4, def: 3 },
  toggle: { label: 'plain sync.Mutex (compare)', def: false },
  seed: 22,
  build: ({ workers: N, fix: plain }) => {
    const R = plain ? 'Lock' : 'RLock'
    const RU = plain ? 'Unlock' : 'RUnlock'
    const source = `package main

import (
	"fmt"
	"sync"
	"time"
)

type Config struct {
	mu   sync.${plain ? 'Mutex' : 'RWMutex'} // guards data
	data map[string]string
}

func (c *Config) Get(key string) string {
	c.mu.${R}()
	defer c.mu.${RU}()
	time.Sleep(20 * time.Millisecond) // a slow read, done while holding the lock
	return c.data[key]
}

func (c *Config) Set(key, val string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.data[key] = val
}

func main() {
	cfg := &Config{data: map[string]string{"mode": "v1"}}
	var wg sync.WaitGroup
	for r := 1; r <= ${N}; r++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 2 {
				fmt.Println("reader", r, "sees mode", cfg.Get("mode"))
			}
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		time.Sleep(10 * time.Millisecond)
		cfg.Set("mode", "v2")
		fmt.Println("writer: set mode v2")
	}()
	wg.Wait()
}
`
    const L = lines(source)
    const V = 'cfg.data["mode"]'
    const get: Instr[] = plain
      ? [
          { op: 'lock', m: 'mu', line: L('c.mu.Lock()', 1) },
          { op: 'sleep', n: 6, line: L('time.Sleep(20') },
          { op: 'load', v: V, into: 'v', line: L('return c.data[key]') },
          { op: 'unlock', m: 'mu', line: L('defer c.mu.Unlock()', 1) },
        ]
      : [
          { op: 'rlock', rw: 'mu', line: L('c.mu.RLock()') },
          { op: 'sleep', n: 6, line: L('time.Sleep(20') },
          { op: 'load', v: V, into: 'v', line: L('return c.data[key]') },
          { op: 'runlock', rw: 'mu', line: L('defer c.mu.RUnlock()') },
        ]
    const reader: Instr[] = [
      ...forLoop('i', 1, 2, [
        ...get,
        { op: 'print', text: (e) => `reader ${s(e, 'r')} sees mode ${s(e, 'v')}`, line: L('fmt.Println("reader"') },
      ]),
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()', 1) },
    ]
    const writer: Instr[] = [
      { op: 'sleep', n: 1, line: L('time.Sleep(10') },
      plain ? { op: 'lock', m: 'mu', line: L('c.mu.Lock()', 2) } : { op: 'wlock', rw: 'mu', line: L('c.mu.Lock()') },
      { op: 'store', v: V, val: 'v2', line: L('c.data[key] = val') },
      plain ? { op: 'unlock', m: 'mu', line: L('defer c.mu.Unlock()', 2) } : { op: 'wunlock', rw: 'mu', line: L('defer c.mu.Unlock()') },
      { op: 'print', text: 'writer: set mode v2', line: L('fmt.Println("writer') },
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()', 2) },
    ]
    const main: Instr[] = [
      ...forLoop('r', 1, N, [
        { op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)', 1) },
        { op: 'go', proc: 'reader', args: (e) => ({ r: e.r }), name: (e) => `func1 (reader ${s(e, 'r')})`, line: L('go func()', 1) },
      ]),
      { op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)', 2) },
      { op: 'go', proc: 'writer', name: 'func2 (writer)', line: L('go func()', 2) },
      { op: 'wgWait', wg: 'wg', line: L('wg.Wait()') },
    ]
    return {
      source,
      prog: {
        procs: { main, reader, writer },
        main: 'main',
        wgs: ['wg'],
        mutexes: plain ? ['mu'] : [],
        rwmutexes: plain ? [] : ['mu'],
        vars: [{ name: V, val: 'v1' }],
      },
      check: (f) => {
        if (plain)
          return {
            ok: true,
            text: `Plain Mutex: every Get held mu alone, so the ${2 * N} reads ran one after another. The run ended at t=${f.t}; compare with the RWMutex.`,
          }
        const peak = f.rwmutexes.find((m) => m.name === 'mu')?.peakReaders ?? 0
        return {
          ok: true,
          text: `Up to ${peak} readers held mu at the same time, and the writer always held it alone. The run ended at t=${f.t}.`,
        }
      },
    }
  },
}

const pipelineCancel: ScenarioDef = {
  id: 'pipeline-cancel',
  title: 'Stopping a pipeline early: leak vs done channel',
  explain: [
    'main wants only the first value from `gen → sq`, then moves on. Without the fix nobody receives again: `sq` blocks forever on `out <- n * n`, and `gen` blocks on `out <- n` because `sq` stopped receiving. Both goroutines are **leaked**: the deadlock detector stays silent because main is still alive.',
    'With the done channel (the Go blog\'s "Pipelines and cancellation" pattern), every send in a stage is a `select` that also waits on `<-done`. One `close(done)` from main makes that case ready in every stage, so each returns and its deferred `close(out)` runs.',
    'Tick "done channel" and step to the end: the stages finish before main does, instead of being killed blocked when the program exits.',
  ],
  toggle: { label: 'done channel', def: false },
  seed: 1,
  build: ({ fix }) => {
    const source = fix
      ? `package main

import (
	"fmt"
	"time"
)

func gen(done <-chan struct{}, nums ...int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, n := range nums {
			select {
			case out <- n:
			case <-done:
				return
			}
		}
	}()
	return out
}

func sq(done <-chan struct{}, in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			select {
			case out <- n * n:
			case <-done:
				return
			}
		}
	}()
	return out
}

func main() {
	done := make(chan struct{})
	out := sq(done, gen(done, 1, 2, 3, 4))
	fmt.Println(<-out) // main only wants the first value
	close(done)        // tell every stage to stop
	fmt.Println("main: doing other work")
	time.Sleep(100 * time.Millisecond)
}
`
      : `package main

import (
	"fmt"
	"time"
)

func gen(nums ...int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, n := range nums {
			out <- n // blocks forever once sq stops receiving
		}
	}()
	return out
}

func sq(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			out <- n * n // blocks forever once main stops receiving
		}
	}()
	return out
}

func main() {
	out := sq(gen(1, 2, 3, 4))
	fmt.Println(<-out) // main only wants the first value
	fmt.Println("main: doing other work")
	time.Sleep(100 * time.Millisecond) // gen and sq are stuck meanwhile
}
`
    const L = lines(source)
    const sendOrDone = (ch: string, val: (e: Env) => Val, line: number): Instr =>
      fix
        ? { op: 'select', cases: [{ kind: 'send', ch, val }, { kind: 'recv', ch: 'done', to: 'stop' }], line }
        : { op: 'send', ch, val, line }
    const gen: Instr[] = [
      ...forLoop('k', 1, 4, [sendOrDone('gen.out', (e) => e.k, fix ? L('select {', 1) : L('out <- n'))]),
      { op: 'label', name: 'stop' },
      { op: 'close', ch: 'gen.out', line: L('defer close(out)', 1) },
    ]
    const sq: Instr[] = [
      ...rangeLoop('gen.out', 'n', L('for n := range in'), [
        { op: 'work', n: 1, what: 'n * n', line: fix ? L('case out <- n * n') : L('out <- n * n') },
        sendOrDone('sq.out', (e) => n(e, 'n') * n(e, 'n'), fix ? L('select {', 2) : L('out <- n * n')),
      ]),
      { op: 'label', name: 'stop' },
      { op: 'close', ch: 'sq.out', line: L('defer close(out)', 2) },
    ]
    const main: Instr[] = [
      ...(fix ? [{ op: 'make', ch: 'done', line: L('done := make') } as Instr] : []),
      { op: 'make', ch: 'gen.out', line: L('out := make', 1) },
      { op: 'go', proc: 'gen', name: 'gen.func1', line: L('go func()', 1) },
      { op: 'make', ch: 'sq.out', line: L('out := make', 2) },
      { op: 'go', proc: 'sq', name: 'sq.func1', line: L('go func()', 2) },
      { op: 'recv', ch: 'sq.out', into: 'v', line: L('fmt.Println(<-out)') },
      { op: 'print', text: (e) => s(e, 'v'), line: L('fmt.Println(<-out)') },
      ...(fix ? [{ op: 'close', ch: 'done', line: L('close(done)') } as Instr] : []),
      { op: 'print', text: 'main: doing other work', line: L('fmt.Println("main') },
      { op: 'sleep', n: 10, line: L('time.Sleep') },
    ]
    return {
      source,
      prog: {
        procs: { main, gen, sq },
        main: 'main',
        chans: [
          ...(fix ? [{ name: 'done', cap: 0, zero: STRUCT0 }] : []),
          { name: 'gen.out', cap: 0, zero: 0 },
          { name: 'sq.out', cap: 0, zero: 0 },
        ],
      },
      check: (f) => {
        const stuck = f.gs.filter((g) => g.id !== 1 && g.status !== 'done')
        return stuck.length === 0
          ? { ok: true, text: 'No leak: close(done) let every stage return before main finished.' }
          : {
              ok: false,
              text: `${stuck.length} goroutine${stuck.length === 1 ? '' : 's'} leaked (${stuck.map((g) => g.name).join(', ')}): blocked on a send nobody will ever receive. Only the program's exit stopped them; in a server they would stay forever.`,
            }
      },
    }
  },
}

const doneBroadcast: ScenarioDef = {
  id: 'done-broadcast',
  title: 'close(done): one close wakes every worker',
  explain: [
    'Each worker loops on a `select` that waits for either a job or `<-done`. A send on `jobs` is received by exactly **one** worker.',
    'After the jobs are handed out, every worker is parked in its `select`. main then calls `close(done)` once. A receive from a closed channel is always ready, so that single close wakes **all** of them in the same step (see the event log), and every later `<-done` returns immediately too.',
    'Each worker returns and calls `wg.Done()`; `wg.Wait()` lets main finish only after all of them stopped. `context.Context` cancellation works the same way: `ctx.Done()` is a channel that gets closed.',
  ],
  workers: { label: 'workers', min: 2, max: 5, def: 3 },
  seed: 1,
  build: ({ workers: N }) => {
    const J = 3
    const source = `package main

import (
	"fmt"
	"sync"
	"time"
)

func worker(id int, jobs <-chan int, done <-chan struct{}, wg *sync.WaitGroup) {
	defer wg.Done()
	for {
		select {
		case <-done:
			fmt.Println("worker", id, "stopping")
			return
		case j := <-jobs:
			time.Sleep(10 * time.Millisecond) // handle the job
			fmt.Println("worker", id, "handled job", j)
		}
	}
}

func main() {
	jobs := make(chan int)
	done := make(chan struct{})
	var wg sync.WaitGroup
	for i := 1; i <= ${N}; i++ {
		wg.Add(1)
		go worker(i, jobs, done, &wg)
	}
	for j := 1; j <= ${J}; j++ {
		jobs <- j
	}
	time.Sleep(100 * time.Millisecond) // the workers go idle
	close(done)                        // one close: every <-done is now ready
	wg.Wait()
	fmt.Println("main: all workers stopped")
}
`
    const L = lines(source)
    const worker: Instr[] = [
      { op: 'label', name: 'loop' },
      {
        op: 'select',
        cases: [
          { kind: 'recv', ch: 'done', to: 'stop' },
          { kind: 'recv', ch: 'jobs', into: 'j', to: 'job' },
        ],
        line: L('select {'),
      },
      { op: 'label', name: 'job' },
      { op: 'sleep', n: 2, line: L('time.Sleep(10') },
      { op: 'print', text: (e) => `worker ${s(e, 'id')} handled job ${s(e, 'j')}`, line: L('fmt.Println("worker", id, "handled') },
      { op: 'jmp', to: 'loop' },
      { op: 'label', name: 'stop' },
      { op: 'print', text: (e) => `worker ${s(e, 'id')} stopping`, line: L('fmt.Println("worker", id, "stopping")') },
      { op: 'wgDone', wg: 'wg', line: L('defer wg.Done()') },
    ]
    const main: Instr[] = [
      { op: 'make', ch: 'jobs', line: L('jobs := make') },
      { op: 'make', ch: 'done', line: L('done := make') },
      ...forLoop('i', 1, N, [
        { op: 'wgAdd', wg: 'wg', n: 1, line: L('wg.Add(1)') },
        { op: 'go', proc: 'worker', args: (e) => ({ id: e.i }), name: (e) => `worker(${s(e, 'i')})`, line: L('go worker') },
      ]),
      ...forLoop('j', 1, J, [{ op: 'send', ch: 'jobs', val: (e) => e.j, line: L('jobs <- j') }]),
      { op: 'sleep', n: 14, line: L('time.Sleep(100') },
      { op: 'close', ch: 'done', line: L('close(done)') },
      { op: 'wgWait', wg: 'wg', line: L('wg.Wait()') },
      { op: 'print', text: 'main: all workers stopped', line: L('fmt.Println("main') },
    ]
    return {
      source,
      prog: {
        procs: { main, worker },
        main: 'main',
        wgs: ['wg'],
        chans: [
          { name: 'jobs', cap: 0, zero: 0 },
          { name: 'done', cap: 0, zero: STRUCT0 },
        ],
      },
      check: (f) => {
        const stopped = f.output.filter((o) => o.endsWith(' stopping')).length
        return stopped === N
          ? { ok: true, text: `All ${N} workers stopped from a single close(done); nobody had to send ${N} separate messages.` }
          : { ok: false, text: `Only ${stopped} of ${N} workers stopped.` }
      },
    }
  },
}

export const SCENARIOS: Record<ScenarioDef['id'], ScenarioDef> = {
  goroutines,
  unbuffered,
  buffered,
  'close-range': closeRange,
  select,
  race,
  mutex,
  deadlock,
  'worker-pool': workerPool,
  pipeline,
  'fan-in': fanIn,
  rwmutex,
  'pipeline-cancel': pipelineCancel,
  'done-broadcast': doneBroadcast,
}

export function defaultParams(def: ScenarioDef, props: { workers?: number; buffer?: number; fix?: boolean }): Params {
  const clamp = (v: number, r: Range) => Math.min(r.max, Math.max(r.min, Math.round(v)))
  return {
    workers: def.workers ? clamp(props.workers ?? def.workers.def, def.workers) : 1,
    buffer: def.buffer ? clamp(props.buffer ?? def.buffer.def, def.buffer) : 0,
    fix: def.toggle ? (props.fix ?? def.toggle.def) : false,
  }
}
