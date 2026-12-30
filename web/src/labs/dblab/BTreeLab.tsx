/** Interactive B+tree: search, insert (splits), delete (borrow/merge), range scan — step by step. */
import { useState } from 'react'
import { StepControls, useReducedMotion, useStepper } from '../../viz/kit.tsx'
import { Button, Segmented, Status, cx, inputCls } from '../../viz/b/ui.tsx'
import { BTree, numCmp, traced, type BFrame, type Rec } from './btree.ts'
import { rng } from './sims.ts'
import { StepTransition, useStepDirection } from '../../viz/motion.tsx'
import { BTreeSvg, Card, Stat } from './ui.tsx'

const START = [5, 12, 18, 23, 31, 40, 47, 52, 60, 66, 71, 80]

function fresh(order: number) {
  const t = new BTree<number>(order, numCmp)
  for (const k of START) t.insert(k)
  return t
}

const KIND_LABEL: Record<BFrame<number>['kind'], string> = {
  visit: 'read node',
  insert: 'insert',
  overflow: 'overflow',
  split: 'split',
  root: 'new root',
  found: 'found',
  notfound: 'not found',
  scan: 'next leaf',
  delete: 'delete',
  borrow: 'borrow',
  merge: 'merge',
  shrink: 'shrink',
  done: 'done',
}

export function BTreeLab() {
  const [order, setOrder] = useState(4)
  // the tree is a mutable engine object; every operation also produces immutable frames to render
  const [tree, setTree] = useState(() => fresh(4))
  const [frames, setFrames] = useState<BFrame<number>[]>(() => [{ kind: 'done', tree: tree.snapshot(), hl: [], note: `A B+tree of order 4 holding ${START.length} keys.` }])
  const [title, setTitle] = useState('Initial tree')
  const [key, setKey] = useState('35')
  const [lo, setLo] = useState('20')
  const [hi, setHi] = useState('50')
  const [seed, setSeed] = useState(1)
  const reduced = useReducedMotion()
  const s = useStepper(frames.length, 900)

  const run = (label: string, fn: (t: BTree<number>, rec: Rec) => void) => {
    const fr = traced(tree, (rec) => fn(tree, rec))
    setFrames(fr)
    setTitle(label)
    // play the new operation from its first frame (or jump to the end with reduced motion)
    if (reduced) s.setIndex(fr.length - 1)
    else {
      s.setIndex(0)
      s.setPlaying(true)
    }
  }
  const num = (v: string) => {
    const n = Number(v)
    return Number.isFinite(n) && v.trim() !== '' ? Math.trunc(n) : null
  }
  const k = num(key)

  const reset = (o: number) => {
    setOrder(o)
    const t = fresh(o)
    setTree(t)
    setFrames([{ kind: 'done', tree: t.snapshot(), hl: [], note: `A B+tree of order ${o} holding ${START.length} keys.` }])
    setTitle('Initial tree')
    s.reset()
  }

  const cur = frames[Math.min(s.index, frames.length - 1)]
  const st = tree.stats()
  const errs = tree.check()
  const dir = useStepDirection(s.index)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface-2/40 p-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">Order (max children)</span>
          <Segmented<string> label="B-tree order" value={String(order)} onChange={(v) => reset(Number(v))} options={['3', '4', '5', '6'].map((v) => ({ value: v, label: v }))} />
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
          Key
          <input value={key} onChange={(e) => setKey(e.target.value)} inputMode="numeric" className={cx(inputCls, 'w-20')} onKeyDown={(e) => e.key === 'Enter' && k !== null && run(`Insert ${k}`, (t, rec) => t.insert(k, rec))} />
        </label>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="primary" disabled={k === null} onClick={() => run(`Insert ${k}`, (t, rec) => t.insert(k!, rec))}>Insert</Button>
          <Button disabled={k === null} onClick={() => run(`Search ${k}`, (t, rec) => t.search(k!, rec))}>Search</Button>
          <Button disabled={k === null} onClick={() => run(`Delete ${k}`, (t, rec) => t.delete(k!, rec))}>Delete</Button>
        </div>
        <div className="flex items-end gap-1.5">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
            from
            <input value={lo} onChange={(e) => setLo(e.target.value)} inputMode="numeric" className={cx(inputCls, 'w-16')} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-3">
            to
            <input value={hi} onChange={(e) => setHi(e.target.value)} inputMode="numeric" className={cx(inputCls, 'w-16')} />
          </label>
          <Button
            disabled={num(lo) === null || num(hi) === null}
            onClick={() => {
              const a = num(lo)!
              const b = num(hi)!
              const got: number[] = []
              run(`Range scan ${a}…${b}`, (t, rec) => {
                t.scan(a, (x) => (x <= b ? (got.push(x), true) : false), rec)
              })
              setTitle(`Range scan ${a}…${b} → [${got.join(', ')}]`)
            }}
          >
            Range scan
          </Button>
        </div>
        <Button
          onClick={() => {
            const r = rng(seed * 7919)
            setSeed(seed + 1)
            run('Insert 8 random keys', (t, rec) => {
              for (let i = 0; i < 8; i++) t.insert(1 + Math.floor(r() * 99), rec)
            })
          }}
        >
          +8 random
        </Button>
        <Button variant="ghost" onClick={() => reset(order)}>Reset tree</Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StepControls s={s} label="B-tree operation steps" />
        <span className="text-sm font-medium text-ink">{title}</span>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Card>
          <BTreeSvg tree={cur.tree!} hl={cur.hl} fmt={(x) => String(x)} label={`B-tree, ${title}, step ${s.index + 1}: ${cur.note}`} />
          <StepTransition stepKey={`${title}:${s.index}`} direction={dir} className="mt-2 rounded-md bg-surface-2/60 px-2 py-1.5 text-sm text-ink-2">
            <p aria-live="polite">
              <span className="mr-1.5 rounded border border-line px-1 font-mono text-[11px] text-ink-3">{KIND_LABEL[cur.kind]}</span>
              {cur.note}
            </p>
          </StepTransition>
          <p className="mt-1 text-[11px] text-ink-3">Highlighted (thick outline + ▼) = node being read or changed. Rectangles with rounded corners are leaves; dashed arrows are leaf right-links.</p>
        </Card>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="keys" value={st.size} />
            <Stat label="height (levels)" value={st.height} />
            <Stat label="nodes" value={st.nodes} sub={`${st.leaves} leaves`} />
            <Stat label="leaf fill" value={`${Math.round(st.fill * 100)}%`} />
          </div>
          <Stat label="node reads for any lookup" value={st.height} sub="= height, whatever the key" />
          {errs.length === 0 ? <Status kind="ok">Invariants hold: sorted, balanced, every node within its fill limits.</Status> : <Status kind="err">{errs[0]}</Status>}
          <Card title="Operation log">
            <ol className="max-h-48 space-y-0.5 overflow-y-auto text-xs">
              {frames.map((f, i) => (
                <li key={i}>
                  <button type="button" onClick={() => s.setIndex(i)} className={cx('w-full rounded px-1 text-left transition-colors duration-200', i === s.index ? 'bg-accent-soft text-ink' : 'text-ink-3 hover:text-ink')} aria-current={i === s.index ? 'step' : undefined}>
                    {i + 1}. {f.note}
                  </button>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  )
}
