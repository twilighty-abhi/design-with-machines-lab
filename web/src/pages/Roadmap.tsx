import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { levels, prodStages, projectIndex as projects, tracks } from '../content/catalog.ts'
import type { Level, Module, TrackId } from '../types/content.ts'
import { useProgress } from '../store/progress.ts'
import { flatById, moduleById } from '../lib/course.ts'
import { recommendNext } from '../lib/stats.ts'
import { scrollBehavior } from '../lib/motion.ts'
import { Button, Card, Eyebrow, PageHeader, Pill, ProgressBar, StatusDot, buttonClass, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { Markdown } from '../components/Markdown.tsx'

/** Where the learner is: the module holding the next recommended lesson, and that lesson. */
type Here = { levelId?: string; moduleId?: string; lessonId?: string }

/** Layered DAG of a level's modules (edges only for in-level deps; cross-level deps shown as chips). */
function ModuleGraph({ level, hereModuleId, onPick }: { level: Level; hereModuleId?: string; onPick: (id: string) => void }) {
  const s = useProgress()
  const { nodes, edges, w, h } = useMemo(() => {
    const ids = new Set(level.modules.map((m) => m.id))
    const depth: Record<string, number> = {}
    const d = (m: Module): number => {
      if (depth[m.id] !== undefined) return depth[m.id]
      depth[m.id] = 0
      const ds = m.dependsOn.filter((x) => ids.has(x)).map((x) => d(level.modules.find((mm) => mm.id === x)!))
      return (depth[m.id] = ds.length ? Math.max(...ds) + 1 : 0)
    }
    level.modules.forEach(d)
    const cols: Record<number, Module[]> = {}
    level.modules.forEach((m) => (cols[depth[m.id]] ??= []).push(m))
    const NW = 150, NH = 44, GX = 40, GY = 14
    const pos: Record<string, { x: number; y: number }> = {}
    const ncol = Object.keys(cols).length
    let maxRows = 0
    Object.entries(cols).forEach(([c, ms]) => { maxRows = Math.max(maxRows, ms.length); ms.forEach((m, r) => (pos[m.id] = { x: Number(c) * (NW + GX), y: r * (NH + GY) })) })
    const edges = level.modules.flatMap((m) => m.dependsOn.filter((x) => ids.has(x)).map((from) => ({ from: pos[from], to: pos[m.id], key: from + m.id })))
    return { nodes: level.modules.map((m) => ({ m, ...pos[m.id], NW, NH })), edges: edges.map((e) => ({ ...e, NW, NH })), w: ncol * (NW + GX) - GX, h: maxRows * (NH + GY) - GY }
  }, [level])
  if (!level.modules.length) return null
  return (
    <div className="overflow-x-auto pb-2">
      <div className="relative" style={{ width: w, height: h }} role="list" aria-label={`Module dependency graph for level ${level.number}`}>
        <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden>
          {edges.map((e) => {
            const x1 = e.from.x + e.NW, y1 = e.from.y + e.NH / 2, x2 = e.to.x, y2 = e.to.y + e.NH / 2
            return <path key={e.key} d={`M${x1},${y1} C${x1 + 20},${y1} ${x2 - 20},${y2} ${x2},${y2}`} fill="none" stroke="var(--line)" strokeWidth={1.5} markerEnd="url(#arr)" />
          })}
          <defs><marker id="arr" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="var(--ink-3)" /></marker></defs>
        </svg>
        {nodes.map(({ m, x, y, NW, NH }) => {
          const ready = m.lessons.filter((l) => l.status === 'ready')
          const done = m.lessons.filter((l) => s.lessons[l.id]?.completedAt).length
          return (
            <button key={m.id} role="listitem" type="button" onClick={() => onPick(m.id)} style={{ left: x, top: y, width: NW, height: NH }}
              className={cx('absolute flex flex-col justify-center rounded-lg border px-2.5 text-left text-xs leading-tight hover:border-accent', m.id === hereModuleId ? 'border-accent bg-accent-soft/50' : done === m.lessons.length && done > 0 ? 'border-ok/50 bg-ok/5' : ready.length ? 'border-line bg-surface' : 'border-dashed border-line bg-surface-2/40')}>
              <span className="truncate font-medium text-ink">{m.number}. {m.title}</span>
              <span className="truncate text-xs text-ink-3">{m.id === hereModuleId && 'You are here · '}{done}/{m.lessons.length} done{ready.length < m.lessons.length && ` · ${m.lessons.length - ready.length} planned`}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ModuleRow({ m, open, toggle, here }: { m: Module; open: boolean; toggle: () => void; here: Here }) {
  const s = useProgress()
  const done = m.lessons.filter((l) => s.lessons[l.id]?.completedAt).length
  const cross = m.dependsOn.map((id) => moduleById[id]).filter(Boolean)
  const isHere = m.id === here.moduleId
  const complete = done === m.lessons.length && done > 0
  return (
    <li id={m.id} className={cx('rounded-xl border bg-surface', isHere ? 'border-accent/50' : 'border-line')}>
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-surface-2/50 sm:px-4">
        <span aria-hidden className={'text-xs text-ink-3 transition-transform ' + (open ? 'rotate-90' : '')}>▶</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-ink">{m.number}. {m.title}</span>
            {isHere && <Pill tone="accent">You are here</Pill>}
            {complete && <Pill tone="ok"><Icon name="check" size={12} />Done</Pill>}
          </span>
          <span className={cx('mt-0.5 block text-sm text-ink-3', !open && 'line-clamp-2 sm:line-clamp-1')}>{m.summary}</span>
        </span>
        <span className="hidden w-28 sm:block"><ProgressBar value={m.lessons.length ? done / m.lessons.length : 0} label={`${m.title} progress`} tone="ok" /></span>
        <span className="w-10 shrink-0 text-right text-xs tabular-nums text-ink-3">{done}/{m.lessons.length}</span>
      </button>
      {open && (
        <div className="border-t border-line px-2 py-3 sm:px-4">
          {cross.length > 0 && (
            <p className="mb-2 px-2 text-xs text-ink-3">
              Recommended first:{' '}
              {cross.map((c, i) => (
                <span key={c.module.id}>{i > 0 && ', '}<Link to={`/roadmap?track=${c.level.track ?? 'go'}#${c.module.id}`} className="text-accent-ink hover:underline">{c.level.id.toUpperCase()} · {c.module.title}</Link></span>
              ))}
            </p>
          )}
          <ul className="space-y-0.5">
            {m.lessons.map((l) => {
              const lp = s.lessons[l.id]
              const status = lp?.completedAt ? 'done' : lp?.firstVisitedAt ? 'current' : l.status === 'ready' ? 'ready' : 'planned'
              const isNext = l.id === here.lessonId
              return (
                <li key={l.id}>
                  <Link to={`/lesson/${l.id}`} className={cx('group flex min-h-11 items-center gap-3 rounded-lg px-2 py-2', isNext ? 'bg-accent-soft/60 hover:bg-accent-soft' : 'hover:bg-surface-2')}>
                    <StatusDot status={status} />
                    <span className="min-w-0 flex-1">
                      <span className={cx('text-sm group-hover:text-accent-ink', isNext ? 'font-semibold text-ink' : status === 'done' ? 'text-ink-2' : 'text-ink')}>{l.title}</span>
                    </span>
                    {isNext && <Pill tone="accent" className="shrink-0">Next up</Pill>}
                    {l.status === 'planned' && <span className="shrink-0 rounded border border-dashed border-line px-1.5 text-xs uppercase tracking-wide text-ink-3">planned</span>}
                    {lp?.bookmarked && <span title="Bookmarked" className="shrink-0 text-xs text-accent-ink"><span aria-hidden>★</span><span className="sr-only">Bookmarked</span></span>}
                    {lp?.needsRevision && <span title="Needs revision" className="shrink-0 text-xs text-warn"><span aria-hidden>↻</span><span className="sr-only">Needs revision</span></span>}
                    <span className="shrink-0 text-xs tabular-nums text-ink-3">{l.minutes} min</span>
                  </Link>
                </li>
              )
            })}
          </ul>
          {m.concepts.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line px-2 pt-3">
              <span className="text-xs font-semibold text-ink-3">Covers</span>
              {m.concepts.map((c) => <span key={c} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2">{c}</span>)}
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/** A level's authoring plan, loaded on demand: it only matters while the level has planned lessons. */
function ContentPlan({ levelId }: { levelId: string }) {
  const [plan, setPlan] = useState<string>()
  useEffect(() => {
    let live = true
    import('../content/levels/plans.ts').then((m) => live && setPlan(m.contentPlans[levelId]), () => {})
    return () => { live = false }
  }, [levelId])
  if (!plan) return null
  return (
    <details className="rounded-lg border border-dashed border-line px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium text-ink">Content plan for this level</summary>
      <Markdown text={plan} className="mt-2 text-sm" />
    </details>
  )
}

function LevelSection({ level, open, setOpen, here }: { level: Level; open: Record<string, boolean>; setOpen: (id: string, v?: boolean) => void; here: Here }) {
  const s = useProgress()
  const all = level.modules.flatMap((m) => m.lessons)
  const done = all.filter((l) => s.lessons[l.id]?.completedAt).length
  const ready = all.filter((l) => l.status === 'ready').length
  const isHere = level.id === here.levelId
  const expanded = open[level.id] ?? (here.levelId ? isHere : level.number === 1)
  const moduleOpen = (id: string) => open[id] ?? id === here.moduleId
  const levelProjects = projects.filter((p) => level.projectIds.includes(p.id))
  const written = ready === all.length && all.length > 0
  const statusLabel = written ? 'Complete content' : ready ? `${ready}/${all.length} lessons written` : 'Planned'
  return (
    <section id={level.id}>
      <Card as="div" className={cx('!p-0', isHere && 'border-accent/50')}>
        <button type="button" onClick={() => setOpen(level.id, !expanded)} aria-expanded={expanded} className="flex w-full items-start gap-3 rounded-[inherit] px-4 py-4 text-left hover:bg-surface-2/40 sm:gap-4 sm:px-5">
          <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-semibold', isHere ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink')}>{level.id.toUpperCase()}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-lg font-semibold leading-snug text-ink">{level.title}</span>
              {isHere && <Pill tone="accent">You are here</Pill>}
            </span>
            <span className="mt-0.5 block text-sm text-ink-3">{level.goal}</span>
            <span className="mt-2.5 flex items-center gap-2">
              <ProgressBar value={all.length ? done / all.length : 0} label={`${level.id.toUpperCase()} progress`} tone="ok" className="max-w-56 flex-1" />
              <span className="text-xs tabular-nums text-ink-3">{done}/{all.length} done</span>
            </span>
            <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
              <span className={cx('inline-block rounded-full border px-2 py-0.5', written ? 'border-ok/40 text-ok' : ready ? 'border-warn/40 text-warn' : 'border-dashed border-line')}>{statusLabel}</span>
              <span>{level.modules.length} modules · ~{level.estimatedHours} h</span>
            </span>
          </span>
          <span aria-hidden className={'mt-3 text-xs text-ink-3 transition-transform ' + (expanded ? 'rotate-90' : '')}>▶</span>
        </button>
        {expanded && (
          <div className="space-y-4 border-t border-line px-3 py-4 sm:px-5 sm:py-5">
            <details open={isHere || undefined} className="group/about rounded-xl border border-line bg-surface-2/40">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                <span aria-hidden className="text-xs text-ink-3 transition-transform group-open/about:rotate-90">▶</span>
                About this level
                <span className="ml-auto hidden text-xs font-normal text-ink-3 sm:inline">objectives · prerequisites · completion criteria · projects · module map</span>
              </summary>
              <div className="space-y-5 border-t border-line px-3 py-4 sm:px-4">
                <div className="grid gap-5 md:grid-cols-3">
                  <div>
                    <Eyebrow>Objectives</Eyebrow>
                    <ul className="list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{level.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
                  </div>
                  <div>
                    <Eyebrow>Prerequisites</Eyebrow>
                    <p className="text-sm text-ink-2">{level.prerequisites.length ? level.prerequisites.map((p) => levels.find((l) => l.id === p)).filter(Boolean).map((l) => `${l!.id.toUpperCase()}: ${l!.title}`).join(', ') : 'None — start here.'}</p>
                    <Eyebrow><span className="mt-4 block">Completion criteria</span></Eyebrow>
                    <ul className="list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{level.completionCriteria.map((o) => <li key={o}>{o}</li>)}</ul>
                  </div>
                  <div>
                    <Eyebrow>Projects</Eyebrow>
                    <ul className="space-y-1 text-sm">{levelProjects.map((p) => <li key={p.id}><Link to={`/projects/${p.id}`} className="text-accent-ink hover:underline">{p.title}</Link> <span className="text-xs text-ink-3">· {p.tier}</span></li>)}</ul>
                    {!levelProjects.length && <p className="text-sm text-ink-3">Defined with the level content.</p>}
                  </div>
                </div>
                {ready < all.length && <ContentPlan levelId={level.id} />}
                <div>
                  <Eyebrow>How the modules connect</Eyebrow>
                  <ModuleGraph level={level} hereModuleId={here.moduleId} onPick={(id) => { setOpen(id, true); document.getElementById(id)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }) }} />
                </div>
              </div>
            </details>
            <ul className="space-y-2">
              {level.modules.map((m) => <ModuleRow key={m.id} m={m} here={here} open={moduleOpen(m.id)} toggle={() => setOpen(m.id, !moduleOpen(m.id))} />)}
            </ul>
          </div>
        )}
      </Card>
    </section>
  )
}

const FLOWS: Record<'go' | 'sd', string[]> = {
  go: ['Variables', 'Types', 'Functions', 'Structs', 'Methods', 'Interfaces', 'Errors', 'Concurrency', 'Backend', 'Advanced Go', 'Production'],
  sd: ['Machines & networks', 'Architecture', 'Databases', 'Distributed systems', 'Scalability', 'Cloud', 'Reliability & security', 'Real-world design'],
}

function ProdPath() {
  const s = useProgress()
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]))
  if (!prodStages.length) return <p className="text-sm text-ink-3">The production path is being written.</p>
  return (
    <ol className="space-y-4">
      {prodStages.map((st, i) => (
        <li key={st.id}>
          <Card>
            <div className="flex items-start gap-3 sm:gap-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 font-mono text-sm font-semibold text-ink">C{i + 1}</span>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-ink">{st.title}</h2>
                <Markdown text={st.summary} className="text-sm" />
                {st.prerequisites.length > 0 && (
                  <p className="mt-2 text-xs text-ink-3">Recommended first: {st.prerequisites.map((id, k) => { const f = flatById[id]; const m = moduleById[id]; return <span key={id}>{k > 0 && ' · '}{f ? <Link className="text-accent-ink hover:underline" to={`/lesson/${id}`}>{f.meta.title}</Link> : m ? <Link className="text-accent-ink hover:underline" to={`/roadmap?track=${m.level.track ?? 'go'}#${id}`}>{m.module.title}</Link> : id}</span> })}</p>
                )}
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {st.projectIds.map((pid) => byId[pid]).filter(Boolean).map((p) => (
                    <li key={p.id}><Link to={`/projects/${p.id}`} className="block min-h-11 rounded-lg border border-line px-3 py-2 hover:border-accent">
                      <span className="text-sm font-medium text-ink">{s.projects[p.id]?.completedAt ? '✓ ' : ''}{p.title}</span>
                      <span className="block text-xs text-ink-3">{p.tier} · ~{p.estimatedHours} h</span>
                    </Link></li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>
        </li>
      ))}
    </ol>
  )
}

export default function Roadmap() {
  const [open, setOpenState] = useState<Record<string, boolean>>({})
  const loc = useLocation()
  const [params, setParams] = useSearchParams()
  const hashMod = moduleById[loc.hash.slice(1)]
  const track = (params.get('track') as TrackId | null) ?? (hashMod?.level.track ?? 'go')
  const setOpen = (id: string, v?: boolean) => setOpenState((o) => ({ ...o, [id]: v ?? !o[id] }))
  useEffect(() => {
    const id = loc.hash.slice(1)
    if (!id) return
    const mod = moduleById[id]
    setOpenState((o) => ({ ...o, [id]: true, ...(mod ? { [mod.level.id]: true } : {}) }))
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }), 50)
  }, [loc.hash])
  const s = useProgress()
  const next = track === 'prod' ? undefined : recommendNext(s, track)
  const here: Here = next ? { levelId: next.level.id, moduleId: next.module.id, lessonId: next.meta.id } : {}
  const started = !!next && !!s.lessons[next.meta.id]?.firstVisitedAt
  const showHere = () => {
    if (!next) return
    setOpenState((o) => ({ ...o, [next.level.id]: true, [next.module.id]: true }))
    setTimeout(() => document.getElementById(next.module.id)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }), 50)
  }
  const info = tracks.find((t) => t.id === track)
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader eyebrow="Roadmap" title={info?.title ?? 'Roadmap'} lead={<>{info?.description} Nothing is locked: prerequisites are recommendations, so explore freely.</>} />
      <div role="tablist" aria-label="Learning tracks" className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-1 sm:flex-row">
        {tracks.map((t, i) => (
          <button key={t.id} role="tab" type="button" aria-selected={track === t.id} onClick={() => setParams({ track: t.id })} className={'min-h-10 flex-1 rounded-lg px-3 py-2 text-left text-sm sm:text-center ' + (track === t.id ? 'bg-accent-soft font-semibold text-ink' : 'text-ink-2 hover:bg-surface-2/60')}>
            <span className={'mr-1.5 font-mono text-xs ' + (track === t.id ? 'text-accent-ink' : 'text-ink-3')}>{['A', 'B', 'C'][i]}</span>{t.title}
          </button>
        ))}
      </div>
      {next && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-accent/30 bg-accent-soft/50 px-4 py-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-xs font-semibold uppercase tracking-[0.07em] text-accent-ink">{started ? 'Continue where you left off' : 'Start here'}</p>
            <p className="mt-0.5 font-semibold leading-snug text-ink">{next.meta.title}</p>
            <p className="mt-0.5 text-xs text-ink-3">{next.level.id.toUpperCase()} · {next.module.title} · {next.meta.minutes} min</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={showHere}>Show on roadmap</Button>
            <Link to={`/lesson/${next.meta.id}`} className={buttonClass('primary')}>{started ? 'Continue' : 'Start'} lesson<Icon name="arrowRight" size={16} /></Link>
          </div>
        </div>
      )}
      {track !== 'prod' && (
        <div>
          <Eyebrow>Concept progression</Eyebrow>
          <ol className="flex flex-wrap items-center gap-1 text-xs text-ink-2" aria-label="Concept progression">
            {FLOWS[track].map((f, i, arr) => <li key={f} className="flex items-center gap-1"><span className="rounded-md border border-line bg-surface px-2 py-1">{f}</span>{i < arr.length - 1 && <span aria-hidden className="text-ink-3">→</span>}</li>)}
          </ol>
        </div>
      )}
      {track !== 'prod' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-3">
          <span className="font-semibold">Lesson status</span>
          <span className="flex items-center gap-1.5"><StatusDot status="done" /> completed</span>
          <span className="flex items-center gap-1.5"><StatusDot status="current" /> started</span>
          <span className="flex items-center gap-1.5"><StatusDot status="ready" /> ready</span>
          <span className="flex items-center gap-1.5"><StatusDot status="planned" /> planned (outline only)</span>
        </div>
      )}
      {track === 'prod' ? <ProdPath /> : levels.filter((lv) => (lv.track ?? 'go') === track).map((lv) => <LevelSection key={lv.id} level={lv} open={open} setOpen={setOpen} here={here} />)}
    </div>
  )
}
