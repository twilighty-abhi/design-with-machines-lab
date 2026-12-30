/** Practice index: incidents, spot-it scenes, drills and quick checks, filtered by kind and part. */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { PracticeRecord } from '../store/progress.ts'
import { useProgress } from '../store/progress.ts'
import { loadPracticeIndex, type PracticeKind, type PracticeMeta } from '../content/practice/load.ts'
import { storyParts } from '../content/stories/catalog.ts'
import { Empty, PageHeader, Pill, ProgressBar, StatusDot, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { kindMeta, kindOrder, levelLabel, recordLabel } from '../viz/practice/common.tsx'

const NONE: Record<string, PracticeRecord> = {}
const partOrder = new Map(storyParts.map((p, i) => [p.id, i]))

function useIndex() {
  const [list, setList] = useState<PracticeMeta[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    loadPracticeIndex().then((l) => { if (live) setList(l) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])
  return { list, failed }
}

function Chip({ on, onClick, children, count }: { on: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-colors',
        on ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink-2 hover:border-ink-3/60 hover:text-ink',
      )}
    >
      {children}
      {count !== undefined && <span className={cx('tabular-nums text-xs', on ? 'text-bg/75' : 'text-ink-3')}>{count}</span>}
    </button>
  )
}

export default function Practice() {
  useEffect(() => { document.title = 'Practice · Design with Machines Lab' }, [])
  const { list, failed } = useIndex()
  const done = useProgress((s) => s.practiceDone ?? NONE)
  const [params, setParams] = useSearchParams()
  const kind = (kindOrder as string[]).includes(params.get('kind') ?? '') ? (params.get('kind') as PracticeKind) : null
  const part = partOrder.has(params.get('part') as never) ? params.get('part') : null
  const set = (key: 'kind' | 'part', v: string | null) =>
    setParams((p) => { const q = new URLSearchParams(p); if (v) q.set(key, v); else q.delete(key); return q }, { replace: true })

  const all = useMemo(
    () => (list ?? []).slice().sort((a, b) => (partOrder.get(a.part) ?? 99) - (partOrder.get(b.part) ?? 99) || kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.title.localeCompare(b.title)),
    [list],
  )
  const byPart = all.filter((m) => !part || m.part === part)
  const shown = byPart.filter((m) => !kind || m.kind === kind)
  const finished = all.filter((m) => done[m.id]).length
  const parts = storyParts.filter((p) => all.some((m) => m.part === p.id && (!kind || m.kind === kind)))
  const next = all.find((m) => !done[m.id])

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Practice"
        title="Make the call"
        lead="Reading about systems is not the same as deciding under pressure. Pick a fix for a live incident, spot the weak part in a design, run the numbers, or check what stuck. Every answer shows what happens and why."
        actions={next && (
          <Link to={`/practice/${next.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2.5 text-[0.9375rem] font-semibold text-on-accent hover:bg-accent/90">
            {finished ? 'Next' : 'Start'}: {next.title}<Icon name="arrowRight" size={15} />
          </Link>
        )}
      />

      {all.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-ink-3">
          <ProgressBar value={finished / all.length} label="Practice items finished" tone="ok" className="w-48" />
          <span className="tabular-nums">{finished} of {all.length} finished</span>
        </div>
      )}

      {all.length > 0 && (
        <div className="mb-8 space-y-3">
          <div role="group" aria-label="Filter by kind" className="flex flex-wrap gap-2">
            <Chip on={!kind} onClick={() => set('kind', null)} count={byPart.length}>All kinds</Chip>
            {kindOrder.map((k) => {
              const n = byPart.filter((m) => m.kind === k).length
              if (!n && kind !== k) return null
              return <Chip key={k} on={kind === k} onClick={() => set('kind', kind === k ? null : k)} count={n}><Icon name={kindMeta[k].icon} size={14} />{kindMeta[k].plural}</Chip>
            })}
          </div>
          <div role="group" aria-label="Filter by part" className="flex flex-wrap gap-1.5">
            <Chip on={!part} onClick={() => set('part', null)}>Every part</Chip>
            {storyParts.filter((p) => all.some((m) => m.part === p.id)).map((p) => (
              <Chip key={p.id} on={part === p.id} onClick={() => set('part', part === p.id ? null : p.id)} count={all.filter((m) => m.part === p.id && (!kind || m.kind === kind)).length}>{p.title}</Chip>
            ))}
          </div>
        </div>
      )}

      {list === null && !failed && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading practice items">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-40 animate-pulse rounded-xl bg-surface-2" />)}
        </div>
      )}
      {failed && <Empty title="Practice items failed to load">Reload the page to try again.</Empty>}
      {list && !all.length && <Empty title="No practice items yet">They are being written.</Empty>}
      {list && all.length > 0 && !shown.length && (
        <Empty title="Nothing matches these filters">
          <span className="flex flex-wrap justify-center gap-x-4 gap-y-1">
            {kind && part && (
              <>
                <button type="button" className="text-accent-ink hover:underline" onClick={() => set('kind', null)}>Every kind in {storyParts.find((p) => p.id === part)?.title ?? part}</button>
                <button type="button" className="text-accent-ink hover:underline" onClick={() => set('part', null)}>{kindMeta[kind].plural} in every part</button>
              </>
            )}
            <button type="button" className="text-accent-ink hover:underline" onClick={() => setParams({}, { replace: true })}>Clear the filters</button>
          </span>
        </Empty>
      )}

      <div className="space-y-10">
        {parts.map((p) => {
          const items = shown.filter((m) => m.part === p.id)
          if (!items.length) return null
          return (
            <section key={p.id} aria-labelledby={`pp-${p.id}`}>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
                <h2 id={`pp-${p.id}`} className="text-lg font-semibold tracking-tight text-ink">{p.title}</h2>
                <span className="text-xs text-ink-3">{items.filter((m) => done[m.id]).length}/{items.length} done</span>
              </div>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((m) => <li key={m.id}><Card m={m} rec={done[m.id]} /></li>)}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Card({ m, rec }: { m: PracticeMeta; rec: PracticeRecord | undefined }) {
  const k = kindMeta[m.kind]
  return (
    <Link to={`/practice/${m.id}`} className="card group flex h-full flex-col p-4 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-accent/60">
      <div className="flex items-center gap-2">
        <Pill tone="accent"><Icon name={k.icon} size={12} />{k.label}</Pill>
        <span className="ml-auto"><StatusDot status={rec ? 'done' : 'ready'} /></span>
      </div>
      <h3 className="mt-2.5 font-semibold leading-snug text-ink group-hover:text-accent-ink">{m.title}</h3>
      <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-2">{m.blurb}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Pill>{levelLabel[m.level]}</Pill>
        <Pill><Icon name="review" size={12} />{m.minutes} min</Pill>
        {rec && (
          <Pill tone="ok">
            <Icon name="check" size={12} />
            {recordLabel(m.kind, rec)}
          </Pill>
        )}
      </div>
    </Link>
  )
}
