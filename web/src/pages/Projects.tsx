import { Link, useParams, useSearchParams } from 'react-router-dom'
import { projects } from '../content/projects-all.ts'
import type { Project } from '../types/content.ts'
import { useProgress } from '../store/progress.ts'
import { flatById, moduleById } from '../lib/course.ts'
import { Callout, Card, Empty, Eyebrow, PageHeader, Pill, ProgressBar, ButtonLink, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { Inline, Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'

const TIERS: Project['tier'][] = ['beginner', 'intermediate', 'advanced', 'professional']
const taskCount = (p: Project) => p.milestones.reduce((n, m) => n + m.tasks.length, 0)

export function ProjectList() {
  const prog = useProgress((s) => s.projects)
  const [params, setParams] = useSearchParams()
  const track = params.get('track') === 'prod' ? 'prod' : 'go'
  const shown = projects.filter((p) => (p.track ?? 'go') === track)
  if (!projects.length) return <Empty title="Projects are being written">Check back soon.</Empty>
  const doneOf = (p: Project) => Object.values(prog[p.id]?.tasks ?? {}).filter(Boolean).length
  const open = TIERS.flatMap((tier) => shown.filter((p) => p.tier === tier)).filter((p) => !prog[p.id]?.completedAt)
  const nextId = (open.find((p) => doneOf(p) > 0) ?? open[0])?.id
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader eyebrow="Projects" title="Build real things" lead="Pick a project, build it in your own editor one milestone at a time, and tick off each task as it works. No full source is handed out. Projects are ordered from easiest to hardest." />
      <div role="tablist" aria-label="Project tracks" className="flex gap-1 rounded-xl border border-line bg-surface p-1">
        {([['go', 'Go track projects'], ['prod', 'Production system engineering (Track C)']] as const).map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={track === t} onClick={() => setParams({ track: t })} className={'flex-1 rounded-lg px-3 py-2 text-sm leading-snug ' + (track === t ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-2 hover:bg-surface-2/60')}>{label}</button>
        ))}
      </div>
      {!shown.length && <Empty title="These projects are being written" />}
      {TIERS.map((tier) => {
        const ps = shown.filter((p) => p.tier === tier)
        if (!ps.length) return null
        return (
          <section key={tier}>
            <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-ink-3">{tier}<span className="text-xs font-normal normal-case tracking-normal">{ps.length} {ps.length === 1 ? 'project' : 'projects'}</span></h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {ps.map((p) => {
                const done = doneOf(p)
                const total = taskCount(p)
                const completed = !!prog[p.id]?.completedAt
                return (
                  <Link key={p.id} to={`/projects/${p.id}`} className={cx('card group flex flex-col p-4 transition-colors hover:border-accent', p.id === nextId && 'border-accent/60')}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.id === nextId && <Pill tone="accent"><Icon name="arrowRight" size={12} />{done ? 'Continue here' : 'Start here'}</Pill>}
                      <Pill tone={completed ? 'ok' : 'neutral'}>{completed && <Icon name="check" size={12} className="[stroke-width:3]" />}{completed ? 'Done' : done ? 'In progress' : 'Not started'}</Pill>
                      <span className="ml-auto text-xs text-ink-3">Level {p.levelId.toUpperCase()} · ~{p.estimatedHours} h</span>
                    </div>
                    <h3 className="mt-2 font-semibold text-ink group-hover:text-accent-ink">{p.title}</h3>
                    <p className="md-inline mt-1 text-sm text-ink-2"><Inline text={p.summary} /></p>
                    <div className="mt-auto pt-3">
                      <ProgressBar value={total ? done / total : 0} label={`${p.title} progress`} tone="ok" />
                      <p className="mt-1.5 text-xs text-ink-3">{done}/{total} tasks · {p.milestones.length} milestones</p>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div>
      <Eyebrow>{title}</Eyebrow>
      <ul className="md-inline list-disc space-y-1.5 pl-4 text-[0.9375rem] leading-snug text-ink-2 marker:text-ink-3">{items.map((x) => <li key={x}><Inline text={x} /></li>)}</ul>
    </div>
  )
}

export function ProjectDetail() {
  const { id = '' } = useParams()
  return <ProjectView key={id} id={id} />
}

function ProjectView({ id }: { id: string }) {
  const p = projects.find((x) => x.id === id)
  const prog = useProgress((s) => s.projects[id])
  const { toggleProjectTask, setProjectNotes } = useProgress.getState()
  if (!p) return <Empty title="Project not found"><ButtonLink to="/projects" variant="ghost">All projects</ButtonLink></Empty>
  const total = taskCount(p)
  const done = Object.values(prog?.tasks ?? {}).filter(Boolean).length
  const next = p.milestones.flatMap((m, mi) => m.tasks.map((t, i) => ({ key: `${m.id}:${i}`, t, m, mi }))).find((x) => !prog?.tasks[x.key])
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-ink-3"><Link to={`/projects?track=${p.track ?? 'go'}`} className="text-accent-ink hover:underline">Projects</Link> / {p.track === 'prod' ? 'Production system engineering' : 'Go track'} / {p.tier}</p>
        <h1 className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{p.title}</h1>
        <p className="md-inline mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-ink-2"><Inline text={p.summary} /></p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Pill tone={prog?.completedAt ? 'ok' : 'neutral'}>{prog?.completedAt && <Icon name="check" size={12} className="[stroke-width:3]" />}{prog?.completedAt ? 'Completed' : done ? 'In progress' : 'Not started'}</Pill>
          <Pill className="capitalize">{p.tier}</Pill>
          <Pill>Level {p.levelId.toUpperCase()}</Pill>
          <Pill>~{p.estimatedHours} h</Pill>
          <Pill>{p.milestones.length} milestones</Pill>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ProgressBar className="w-full max-w-xs" size="md" value={total ? done / total : 0} label="Project progress" tone="ok" />
          <span className="text-sm text-ink-2">{done}/{total} tasks done</span>
        </div>
      </div>
      {next
        ? <Callout tone="key" title={done ? 'Next task' : 'Start here'}><p className="md-inline text-[0.9375rem] text-ink"><Inline text={next.t} /></p><p className="mt-1 text-sm">Milestone {next.mi + 1}: {next.m.title} · <a href={`#milestone-${next.m.id}`} className="font-medium text-accent-ink underline underline-offset-2">Go to this task</a></p></Callout>
        : total > 0 && <Callout tone="tip" title="All tasks done"><p className="text-[0.9375rem]">Every task is ticked. Check your build against “How to evaluate your work” below, then try a stretch goal.</p></Callout>}
      <Card><Eyebrow>What you build and why</Eyebrow><Markdown text={p.description} /></Card>
      <div className="grid gap-5 md:grid-cols-2">
        <List title="What you'll learn" items={p.learn} />
        <div>
          <Eyebrow>What you need first</Eyebrow>
          <ul className="flex flex-wrap gap-1.5">
            {p.requiredConcepts.map((c) => {
              const lesson = flatById[c], mod = moduleById[c]
              const to = lesson ? `/lesson/${c}` : mod ? `/roadmap#${c}` : undefined
              const label = lesson?.meta.title ?? mod?.module.title ?? c
              return <li key={c}>{to ? <Link to={to} className="inline-block rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-accent-ink hover:underline">{label}</Link> : <span className="inline-block rounded-md bg-surface-2 px-2.5 py-1 text-xs text-ink-2">{label}</span>}</li>
            })}
          </ul>
        </div>
        {p.sdConcepts && p.sdConcepts.length > 0 && (
          <div>
            <Eyebrow>System design concepts applied</Eyebrow>
            <ul className="flex flex-wrap gap-1.5">
              {p.sdConcepts.map((c) => { const f = flatById[c]; const m = moduleById[c]; const to = f ? `/lesson/${c}` : m ? `/roadmap?track=sd#${c}` : undefined; const label = f?.meta.title ?? m?.module.title ?? c; return <li key={c}>{to ? <Link to={to} className="inline-block rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-accent-ink hover:underline">{label}</Link> : <span className="inline-block rounded-md bg-surface-2 px-2.5 py-1 text-xs text-ink-2">{label}</span>}</li> })}
            </ul>
          </div>
        )}
        <List title="Features" items={p.features} />
        <List title="Testing requirements" items={p.testing} />
      </div>
      <Card>
        <Eyebrow>Suggested architecture</Eyebrow>
        <Markdown text={p.architecture} />
        <div className="mt-3"><CodeBlock code={p.folderStructure} lang="text" title="folder structure" /></div>
      </Card>
      <section>
        <h2 className="text-xl font-semibold text-ink">Milestones</h2>
        <p className="mb-3 mt-1 text-sm text-ink-2">Work from top to bottom. Tick a task when it works in your own editor; your ticks are saved in this browser.</p>
        <ol className="space-y-3">
          {p.milestones.map((m, mi) => {
            const mdone = m.tasks.filter((_, i) => prog?.tasks[`${m.id}:${i}`]).length
            return (
              <li key={m.id} id={`milestone-${m.id}`} className="card p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="text-[1.0625rem] font-semibold text-ink">{mi + 1}. {m.title}</h3>
                  <span className={'flex items-center gap-1 text-xs font-medium ' + (mdone === m.tasks.length ? 'text-ok' : 'text-ink-3')}>{mdone === m.tasks.length && <Icon name="check" size={13} className="[stroke-width:3]" />}{mdone}/{m.tasks.length} tasks{mdone === m.tasks.length && ' · done'}</span>
                </div>
                <ProgressBar className="mt-2" value={m.tasks.length ? mdone / m.tasks.length : 0} label={`${m.title} progress`} tone="ok" />
                <Markdown text={m.description} className="text-sm" />
                <ul className="mt-3 space-y-1.5">
                  {m.tasks.map((t, i) => {
                    const key = `${m.id}:${i}`
                    return (
                      <li key={key}>
                        <label className={cx('flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-[0.9375rem] leading-snug transition-colors', key === next?.key ? 'border-accent bg-accent-soft/50 text-ink' : 'border-line text-ink-2 hover:border-ink-3/50')}>
                          <input type="checkbox" checked={!!prog?.tasks[key]} onChange={() => toggleProjectTask(p.id, key, total)} className="mt-px h-[1.125rem] w-[1.125rem] shrink-0 accent-[var(--accent)]" />
                          <span className={cx('md-inline min-w-0 flex-1', prog?.tasks[key] && 'text-ink-3 line-through')}><Inline text={t} /></span>
                          {key === next?.key && <Pill tone="accent" className="shrink-0">Next</Pill>}
                        </label>
                      </li>
                    )
                  })}
                </ul>
                {m.hint && <details className="mt-3 text-sm"><summary className="cursor-pointer text-sm font-medium text-accent-ink">Hint</summary><Markdown text={m.hint} className="text-sm" /></details>}
              </li>
            )
          })}
        </ol>
      </section>
      <div className="grid gap-5 md:grid-cols-2">
        <List title="Stretch goals" items={p.stretchGoals} />
        <List title="How to evaluate your work" items={p.evaluation} />
      </div>
      <Card>
        <label className="block">
          <Eyebrow>Your notes</Eyebrow>
          <span className="mb-2 block text-sm text-ink-2">Only for you. Saved in this browser as you type.</span>
          <textarea defaultValue={prog?.notes ?? ''} onChange={(e) => setProjectNotes(p.id, e.target.value)} rows={5} placeholder="Design decisions, links to your repo, what you'd do differently…" className="block w-full rounded-lg border border-line bg-surface-2/50 p-3 text-[0.9375rem] leading-relaxed text-ink" />
        </label>
      </Card>
    </div>
  )
}
