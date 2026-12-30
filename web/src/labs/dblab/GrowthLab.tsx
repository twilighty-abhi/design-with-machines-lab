/** Data growth: seq scan vs B-tree lookup cost from 1k to 1M rows, plus index write amplification. */
import { useMemo, useState } from 'react'
import { Button, Segmented, Status } from '../../viz/b/ui.tsx'
import { Database, planText, type Result } from './engine.ts'
import { btreeHeight, measuredHeight } from './sims.ts'
import { AnimatedValue, Card, ChartLegend, LineChart, Stat } from './ui.tsx'

const SIZES = [1000, 5000, 10000, 20000, 100000, 1000000]
const ROWS_PER_PAGE = 10
const ORDER = 64
const REAL_MAX = 20000
const fmtN = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1000 ? `${n / 1000}k` : String(n))

interface RealRun {
  n: number
  seq: Result
  idx: Result
  insert: { heap: number; index: number; splits: number; indexes: number; rows: number }
}

function realRun(n: number, extraIndexes: number): RealRun {
  const db = new Database({ rowsPerPage: ROWS_PER_PAGE, indexOrder: ORDER })
  db.run('lab', 'CREATE TABLE events (id int PRIMARY KEY, user_id int, kind text, amount int)')
  const users = Math.max(10, Math.floor(n / 20))
  db.bulkLoad('events', Array.from({ length: n }, (_, i) => [i + 1, (i * 7919) % users, ['view', 'click', 'buy'][i % 3], (i * 31) % 500]))
  const q = 'EXPLAIN ANALYZE SELECT * FROM events WHERE user_id = 42'
  const seq = db.run('lab', q).at(-1)!.res
  db.run('lab', 'CREATE INDEX events_user ON events (user_id)')
  const idx = db.run('lab', q).at(-1)!.res
  if (extraIndexes >= 1) db.run('lab', 'CREATE INDEX events_kind ON events (kind)')
  if (extraIndexes >= 2) db.run('lab', 'CREATE INDEX events_amount ON events (amount)')
  const before = { ...db.io }
  const rows = 100
  const vals = Array.from({ length: rows }, (_, i) => `(${n + i + 1}, ${(i * 37) % users}, 'view', ${i})`).join(', ')
  db.run('lab', `INSERT INTO events VALUES ${vals}`)
  return {
    n,
    seq,
    idx,
    insert: { heap: db.io.heapWrites - before.heapWrites, index: db.io.indexWrites - before.indexWrites, splits: db.io.splits - before.splits, indexes: 2 + extraIndexes, rows },
  }
}

export function GrowthLab() {
  const [n, setN] = useState(10000)
  const [extra, setExtra] = useState(1)
  const [real, setReal] = useState<RealRun | null>(null)
  const [busy, setBusy] = useState(false)
  const fill = useMemo(() => measuredHeight(20000, ORDER).fill, [])
  const pts = SIZES.map((x) => ({ n: x, seq: Math.ceil(x / ROWS_PER_PAGE), h: btreeHeight(x, ORDER, fill) }))
  const cur = pts.find((p) => p.n === n)!
  const indexes = 2 + extra
  const go = () => {
    setBusy(true)
    window.setTimeout(() => {
      setReal(realRun(n, extra))
      setBusy(false)
    }, 20)
  }
  const realMatches = real && real.n === n
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-line bg-surface-2/40 p-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">Rows in the table</span>
          <Segmented<string> label="Number of rows" value={String(n)} onChange={(v) => setN(Number(v))} options={SIZES.map((x) => ({ value: String(x), label: fmtN(x) }))} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-ink-3">Indexes on the table</span>
          <Segmented<string> label="Number of indexes" value={String(extra)} onChange={(v) => setExtra(Number(v))} options={[0, 1, 2].map((x) => ({ value: String(x), label: `${x + 2}` , title: x === 0 ? 'primary key + user_id' : x === 1 ? '+ kind' : '+ kind, amount' }))} />
        </div>
        <Button variant="primary" onClick={go} disabled={busy || n > REAL_MAX}>
          {busy ? 'Building…' : n > REAL_MAX ? 'Real run: ≤ 20k rows' : `Build ${fmtN(n)} rows & run EXPLAIN ANALYZE`}
        </Button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Pages read to find one user’s rows">
          <LineChart
            label="Log-log chart: sequential scan pages grow linearly with rows, index lookup pages grow with tree height"
            xs={SIZES}
            logX
            logY
            xFmt={fmtN}
            marker={n}
            yLabel="pages"
            series={[
              { name: 'Seq Scan', color: 'var(--warn)', points: pts.map((p) => p.seq) },
              { name: 'Index lookup', color: 'var(--e-var)', dash: '5 3', points: pts.map((p) => p.h + 1) },
            ]}
          />
          <ChartLegend items={[{ name: 'Seq Scan: every page (∝ n)', color: 'var(--warn)' }, { name: 'B-tree lookup: height + 1 heap page (∝ log n)', color: 'var(--e-var)', dash: true }]} />
        </Card>
        <Card title={`At ${fmtN(n)} rows ${n > REAL_MAX ? '(analytic)' : ''}`}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="heap pages" value={cur.seq.toLocaleString()} sub={`${ROWS_PER_PAGE} rows/page`} />
            <Stat label="B-tree height" value={cur.h} sub={`order ${ORDER}, ~${Math.round(fill * 100)}% full`} />
            <Stat label="seq / index pages" value={`${Math.round(cur.seq / (cur.h + 1)).toLocaleString()}×`} tone="warn" />
            <Stat label="index entries" value={(n * indexes).toLocaleString()} sub={`${indexes} indexes × rows`} />
            <Stat label="writes per INSERT" value={`≥ ${1 + indexes}`} sub={`1 heap + ${indexes} index leaves`} tone={indexes > 2 ? 'warn' : undefined} />
            <Stat label="10× more rows →" value={`+${btreeHeight(n * 10, ORDER, fill) - cur.h} level`} sub="for the index; 10× pages for seq" />
          </div>
          <p className="mt-2 text-xs text-ink-3">
            Heights above {fmtN(REAL_MAX)} use the fill factor measured from a real {fmtN(REAL_MAX)}-key tree of the same order (random insertion order).
          </p>
        </Card>
      </div>

      {realMatches ? (
        <div className="motion-step-in grid gap-3 lg:grid-cols-3">
          <Card title="Without an index on user_id">
            <pre className="overflow-x-auto font-mono text-[11px] text-ink" style={{ fontVariantLigatures: 'none' }}>{planText(real.seq.plan!, true)}</pre>
            <p className="mt-1 text-sm text-ink-2"><b className="text-ink"><AnimatedValue value={real.seq.pagesRead ?? 0} /></b> pages read</p>
          </Card>
          <Card title="After CREATE INDEX events_user">
            <pre className="overflow-x-auto font-mono text-[11px] text-ink" style={{ fontVariantLigatures: 'none' }}>{planText(real.idx.plan!, true)}</pre>
            <p className="mt-1 text-sm text-ink-2"><b className="text-ink"><AnimatedValue value={real.idx.pagesRead ?? 0} /></b> pages read ({Math.round((real.seq.pagesRead ?? 0) / Math.max(1, real.idx.pagesRead ?? 1))}× fewer)</p>
          </Card>
          <Card title={`INSERT of ${real.insert.rows} rows (${real.insert.indexes} indexes)`}>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="heap tuple writes" value={real.insert.heap} />
              <Stat label="index page writes" value={real.insert.index} sub={`${real.insert.splits} node splits`} tone="warn" />
            </div>
            <p className="mt-2 text-sm text-ink-2">Write amplification: each new row costs one heap write plus one write into <i>every</i> index ({(real.insert.index / real.insert.rows).toFixed(1)} index writes per row here).</p>
          </Card>
        </div>
      ) : (
        <Status kind="info">
          {n > REAL_MAX
            ? `At ${fmtN(n)} rows the numbers above are analytic (same page size and fan-out). Pick ≤ 20k rows to build the table for real in the engine.`
            : `Press “Build ${fmtN(n)} rows” to load the table into the teaching engine and compare EXPLAIN ANALYZE before and after adding an index.`}
        </Status>
      )}
    </div>
  )
}
