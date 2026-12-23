import { Link, useParams, useSearchParams } from 'react-router-dom'
import { projects } from '../content/projects-all.ts'
import type { Project } from '../types/content.ts'
import { useProgress } from '../store/progress.ts'
import { flatById, moduleById } from '../lib/course.ts'
import { Card, Empty, Eyebrow, ProgressBar, ButtonLink } from '../components/ui.tsx'
import { Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'

const TIERS: Project['tier'][] = ['beginner', 'intermediate', 'advanced', 'professional']
const taskCount = (p: Project) => p.milestones.reduce((n, m) => n + m.tasks.length, 0)

export function ProjectList() {
  const prog = useProgress((s) => s.projects)
  const [params, setParams] = useSearchParams()
  const track = params.get('track') === 'prod' ? 'prod' : 'go'
  const shown = projects.filter((p) => (p.track ?? 'go') === track)
  if (!projects.length) return <Empty title="Projects are being written">Check back soon.</Empty>
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <Eyebrow>Projects</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Build real things</h1>
        <p className="mt-1 max-w-2xl text-ink-2">Each project is guided milestone by milestone, with no full source handed out. Tick off tasks as you build them in your own editor.</p>
      </div>
      <div role="tablist" aria-label="Project tracks" className="flex gap-1 rounded-xl border border-line bg-surface p-1">
        {([['go', 'Go track projects'], ['prod', 'Production system engineering (Track C)']] as const).map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={track === t} onClick={() => setParams({ track: t })} className={'flex-1 rounded-lg px-3 py-2 text-sm ' + (track === t ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-2 hover:bg-surface-2/60')}>{label}</button>
        ))}
      </div>
      {!shown.length && <Empty title="These projects are being written" />}
      {TIERS.map((tier) => {
        const ps = shown.filter((p) => p.tier === tier)
        if (!ps.length) return null
        return (
          <section key={tier}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-3">{tier}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {ps.map((p) => {
                const done = Object.values(prog[p.id]?.tasks ?? {}).filter(Boolean).length
                const total = taskCount(p)
                return (
                  <Link key={p.id} to={`/projects/${p.id}`} className="group rounded-xl border border-line bg-surface p-4 hover:border-accent">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-ink group-hover:text-accent">{p.title}</h3>
                      {prog[p.id]?.completedAt && <span className="shrink-0 text-xs text-ok">✓ done</span>}
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{p.summary}</p>
                    <p className="mt-2 text-xs text-ink-3">{p.levelId.toUpperCase()} · ~{p.estimatedHours} h · {p.milestones.length} milestones</p>
                    <ProgressBar className="mt-2" value={total ? done / total : 0} label={`${p.title} progress`} tone="ok" />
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
      <ul className="list-disc space-y-1 pl-4 text-sm text-ink-2 marker:text-ink-3">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  )
}

export function ProjectDetail() {
  const { id = '' } = useParams()
  const p = projects.find((x) => x.id === id)
  const prog = useProgress((s) => s.projects[id])
  const { toggleProjectTask, setProjectNotes } = useProgress.getState()
  if (!p) return <Empty title="Project not found"><ButtonLink to="/projects" variant="ghost">All projects</ButtonLink></Empty>
  const total = taskCount(p)
  const done = Object.values(prog?.tasks ?? {}).filter(Boolean).length
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-ink-3"><Link to={`/projects?track=${p.track ?? 'go'}`} className="hover:underline">Projects</Link> / {p.track === 'prod' ? 'Production system engineering' : 'Go track'} / {p.tier}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{p.title}</h1>
        <p className="mt-1 text-ink-2">{p.summary}</p>
        <div className="mt-3 flex items-center gap-3">
          <ProgressBar className="w-48" value={total ? done / total : 0} label="Project progress" tone="ok" />
          <span className="text-xs text-ink-3">{done}/{total} tasks{prog?.completedAt && ' · ✓ completed'}</span>
        </div>
      </div>
      <Card><Markdown text={p.description} /></Card>
      <div className="grid gap-5 md:grid-cols-2">
        <List title="What you'll learn" items={p.learn} />
        <div>
          <Eyebrow>Required concepts</Eyebrow>
          <ul className="flex flex-wrap gap-1.5">
            {p.requiredConcepts.map((c) => {
              const lesson = flatById[c], mod = moduleById[c]
              const to = lesson ? `/lesson/${c}` : mod ? `/roadmap#${c}` : undefined
              const label = lesson?.meta.title ?? mod?.module.title ?? c
              return <li key={c}>{to ? <Link to={to} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2 hover:text-accent">{label}</Link> : <span className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2">{label}</span>}</li>
            })}
          </ul>
        </div>
        {p.sdConcepts && p.sdConcepts.length > 0 && (
          <div>
            <Eyebrow>System design concepts applied</Eyebrow>
            <ul className="flex flex-wrap gap-1.5">
              {p.sdConcepts.map((c) => { const f = flatById[c]; const m = moduleById[c]; const to = f ? `/lesson/${c}` : m ? `/roadmap?track=sd#${c}` : undefined; const label = f?.meta.title ?? m?.module.title ?? c; return <li key={c}>{to ? <Link to={to} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2 hover:text-accent">{label}</Link> : <span className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2">{label}</span>}</li> })}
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
        <h2 className="mb-3 text-xl font-semibold text-ink">Milestones</h2>
        <ol className="space-y-3">
          {p.milestones.map((m, mi) => {
            const mdone = m.tasks.filter((_, i) => prog?.tasks[`${m.id}:${i}`]).length
            return (
              <li key={m.id} className="rounded-xl border border-line bg-surface p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-semibold text-ink">{mi + 1}. {m.title}</h3>
                  <span className={'text-xs ' + (mdone === m.tasks.length ? 'text-ok' : 'text-ink-3')}>{mdone}/{m.tasks.length}</span>
                </div>
                <Markdown text={m.description} className="text-sm" />
                <ul className="mt-2 space-y-1">
                  {m.tasks.map((t, i) => {
                    const key = `${m.id}:${i}`
                    return (
                      <li key={key}>
                        <label className="flex cursor-pointer items-start gap-2 text-sm text-ink-2">
                          <input type="checkbox" checked={!!prog?.tasks[key]} onChange={() => toggleProjectTask(p.id, key, total)} className="mt-1 accent-[var(--accent)]" />
                          <span className={prog?.tasks[key] ? 'text-ink-3 line-through' : ''}>{t}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
                {m.hint && <details className="mt-2 text-sm"><summary className="cursor-pointer text-xs text-accent">Hint</summary><Markdown text={m.hint} className="text-sm" /></details>}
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
          <textarea defaultValue={prog?.notes ?? ''} onBlur={(e) => setProjectNotes(p.id, e.target.value)} rows={4} placeholder="Design decisions, links to your repo, what you'd do differently…" className="w-full rounded-lg border border-line bg-surface-2/50 p-3 text-sm text-ink" />
        </label>
      </Card>
    </div>
  )
}
