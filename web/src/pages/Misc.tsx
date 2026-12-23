import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { glossary, reference } from '../content/catalog.ts'
import { useProgress } from '../store/progress.ts'
import { badges, dueReviews } from '../lib/stats.ts'
import { flatById, readyLessons } from '../lib/course.ts'
import { useLesson } from '../lib/useLesson.ts'
import { search, useSearchCorpus } from '../lib/search.ts'
import { runnerHealth, type Health } from '../lib/runner.ts'
import { Card, Empty, Eyebrow } from '../components/ui.tsx'
import { Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'
import { QuestionCard } from '../components/Quiz.tsx'
import { Playground } from '../components/Playground.tsx'
import { Viz } from '../viz/index.tsx'
import { galleryA } from '../viz/gallery-a.tsx'
import { galleryB } from '../viz/gallery-b.tsx'
import { galleryC } from '../viz/gallery-c.tsx'
import { archGallery } from '../labs/arch/gallery.ts'
import { distGallery } from '../labs/dist/gallery.ts'
import { dbGallery } from '../labs/dblab/gallery.ts'
import { scaleGallery } from '../labs/scale/gallery.ts'
import { cloudGallery } from '../labs/cloud/gallery.ts'
import { sdVizGallery } from '../viz/sd/gallery.ts'

function useHashScroll() {
  const loc = useLocation()
  useEffect(() => {
    const id = decodeURIComponent(loc.hash.slice(1))
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 50)
  }, [loc.hash])
  return decodeURIComponent(loc.hash.slice(1))
}

// ---------------------------------------------------------------- Review (spaced repetition)
export function Review() {
  const s = useProgress()
  const due = dueReviews(s)
  const flagged = Object.entries(s.lessons).filter(([id, l]) => l.needsRevision && !due.includes(id) && flatById[id]?.summary).map(([id]) => id)
  const [active, setActive] = useState<string>()
  const [answers, setAnswers] = useState<Record<number, boolean>>({})
  const lesson = useLesson(active ? flatById[active]?.summary?.id : undefined)
  // review set: up to 4 questions from that lesson, rotating by review count
  const qs = useMemo(() => {
    if (!lesson) return []
    const reps = s.srs[lesson.id]?.reps ?? 0
    const all = lesson.quiz.map((q, i) => ({ q, i }))
    return [...all.slice(reps % all.length), ...all.slice(0, reps % all.length)].slice(0, 4)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id])
  const finished = qs.length > 0 && qs.every(({ i }) => answers[i] !== undefined)
  const firstTry = qs.filter(({ i }) => answers[i]).length

  if (lesson)
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <button type="button" onClick={() => { setActive(undefined); setAnswers({}) }} className="text-sm text-ink-3 hover:underline">← Back to reviews</button>
        <h1 className="text-2xl font-semibold text-ink">Review: {lesson.title}</h1>
        <p className="text-sm text-ink-2">Answer from memory. Your first answer to each question is what counts.</p>
        {qs.map(({ q, i }, k) => (
          <QuestionCard key={i} q={q} index={k} status={answers[i] !== undefined ? { correct: answers[i], attempts: 1 } : undefined} onAnswer={(c) => setAnswers((a) => (a[i] === undefined ? { ...a, [i]: c } : a))} />
        ))}
        {finished && (
          <Card>
            <p className="font-semibold text-ink">{firstTry}/{qs.length} correct on first try</p>
            <p className="mt-1 text-sm text-ink-2">{firstTry / qs.length >= 0.8 ? 'Solid. The next review will be further out.' : 'This one needs another pass — it will come back tomorrow. Re-read the lesson sections you missed.'}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => { s.reviewLesson(lesson.id, firstTry / qs.length); setActive(undefined); setAnswers({}) }} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white dark:text-bg">Save review</button>
              <Link to={`/lesson/${lesson.id}`} className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2">Open lesson</Link>
            </div>
          </Card>
        )}
      </div>
    )

  const Row = ({ id, tag }: { id: string; tag: string }) => {
    const f = flatById[id]
    const c = s.srs[id]
    return (
      <li className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-ink">{f.meta.title}</span><span className="text-xs text-ink-3">{f.module.title}{c && ` · interval ${c.intervalDays} d · ${c.reps} successful reviews`}</span></span>
        <span className="text-xs text-ink-3">{tag}</span>
        <button type="button" onClick={() => setActive(id)} className="rounded-md bg-ink px-3 py-1 text-xs font-semibold text-bg">Review</button>
      </li>
    )
  }
  const upcoming = Object.entries(s.srs).filter(([id, c]) => c.due > Date.now() && flatById[id]?.summary).sort((a, b) => a[1].due - b[1].due)
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Eyebrow>Spaced repetition</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Review</h1>
        <p className="mt-1 text-ink-2">Completed lessons come back on a schedule: sooner when you struggled, later when you answered well (an SM-2-style interval).</p>
      </div>
      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">Due now ({due.length})</h2>
        {due.length ? <ul className="space-y-2">{due.map((id) => <Row key={id} id={id} tag="due" />)}</ul> : <Empty title="Nothing due">Complete lessons and they'll be scheduled here.</Empty>}
      </section>
      {flagged.length > 0 && <section><h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">Marked for revision</h2><ul className="space-y-2">{flagged.map((id) => <Row key={id} id={id} tag="flagged" />)}</ul></section>}
      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-3">Coming up</h2>
          <ul className="space-y-1 text-sm">{upcoming.slice(0, 10).map(([id, c]) => <li key={id} className="flex justify-between text-ink-2"><span>{flatById[id].meta.title}</span><span className="text-ink-3">{new Date(c.due).toLocaleDateString()}</span></li>)}</ul>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Glossary
export function Glossary() {
  const hash = useHashScroll()
  const [q, setQ] = useState('')
  const terms = glossary.filter((g) => !q || (g.term + ' ' + g.definition).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.term.localeCompare(b.term))
  const letters = [...new Set(terms.map((t) => t.term[0].toUpperCase()))]
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Eyebrow>Glossary</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Go terminology</h1>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${glossary.length} terms…`} aria-label="Filter glossary" className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink" />
      {!glossary.length && <Empty title="Glossary is being written" />}
      <nav aria-label="Letters" className="flex flex-wrap gap-1 text-xs">{letters.map((l) => <a key={l} href={`#letter-${l}`} className="rounded px-1.5 py-0.5 text-ink-2 hover:bg-surface-2">{l}</a>)}</nav>
      <dl className="space-y-1">
        {terms.map((g, i) => {
          const first = i === 0 || terms[i - 1].term[0].toUpperCase() !== g.term[0].toUpperCase()
          return (
            <div key={g.id}>
              {first && <p id={`letter-${g.term[0].toUpperCase()}`} className="scroll-mt-20 pt-4 pb-1 font-mono text-xs text-ink-3">{g.term[0].toUpperCase()}</p>}
              <div id={g.id} className={'scroll-mt-20 rounded-lg border px-4 py-3 ' + (hash === g.id ? 'border-accent bg-accent-soft/30' : 'border-line bg-surface')}>
                <dt className="font-semibold text-ink">{g.term}</dt>
                <dd>
                  <Markdown text={g.definition} className="text-sm" />
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {g.lessons?.filter((l) => flatById[l]).map((l) => <Link key={l} to={`/lesson/${l}`} className="text-accent hover:underline">{flatById[l].meta.title}</Link>)}
                    {g.related?.map((r) => { const t = glossary.find((x) => x.id === r); return t ? <a key={r} href={`#${r}`} className="text-ink-3 hover:text-ink">see {t.term}</a> : null })}
                    {g.link && <a href={g.link} target="_blank" rel="noreferrer" className="text-ink-3 hover:text-ink">docs ↗</a>}
                  </div>
                </dd>
              </div>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------- Reference
export function Reference() {
  useHashScroll()
  return (
    <div className="mx-auto flex max-w-6xl gap-8">
      <div className="min-w-0 max-w-3xl flex-1 space-y-8">
        <div>
          <Eyebrow>Quick reference</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Go at a glance</h1>
        </div>
        {!reference.length && <Empty title="Reference is being written" />}
        {reference.map((sec) => (
          <section key={sec.id} id={sec.id} className="scroll-mt-20">
            <h2 className="mb-3 text-xl font-semibold text-ink">{sec.title}</h2>
            <div className="space-y-3">
              {sec.items.map((it) => (
                <div key={it.title} className="rounded-lg border border-line bg-surface p-4">
                  <h3 className="text-sm font-semibold text-ink">{it.title}</h3>
                  {it.description && <Markdown text={it.description} className="text-sm" />}
                  {it.code && <div className="mt-2"><CodeBlock code={it.code} lang={/^\s*(go |\$ )/.test(it.code) ? 'text' : 'go'} compact /></div>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <nav aria-label="Sections" className="sticky top-20 hidden w-44 shrink-0 self-start lg:block">
        <ul className="space-y-1 text-xs">{reference.map((s) => <li key={s.id}><a href={`#${s.id}`} className="text-ink-3 hover:text-ink">{s.title}</a></li>)}</ul>
      </nav>
    </div>
  )
}

// ---------------------------------------------------------------- Search
export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  useSearchCorpus()
  const hits = search(q, 100)
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold text-ink">Search</h1>
      <input autoFocus value={q} onChange={(e) => setParams({ q: e.target.value }, { replace: true })} aria-label="Search query" placeholder="goroutine, :=, strconv.Atoi, defer…" className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
      {q && <p className="text-sm text-ink-3">{hits.length} result{hits.length === 1 ? '' : 's'}</p>}
      <ul className="space-y-2">
        {hits.map((h, i) => (
          <li key={i}><Link to={h.href} className="block rounded-lg border border-line bg-surface px-4 py-3 hover:border-accent">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">{h.kind}</span>
            <span className="block font-medium text-ink">{h.title}</span>
            <span className="block text-xs text-ink-3">{h.subtitle}</span>
            {h.snippet && <span className="mt-1 block text-xs text-ink-2">{h.snippet}</span>}
          </Link></li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------- Lab (visualization gallery)
export function Lab() {
  const items = [...galleryA, ...galleryB, ...galleryC, ...archGallery, ...distGallery, ...dbGallery, ...scaleGallery, ...cloudGallery, ...sdVizGallery]
  const [sel, setSel] = useState(0)
  const it = items[sel]
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <Eyebrow>Visual lab</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Every visualizer, in one place</h1>
        <p className="mt-1 max-w-2xl text-ink-2">The same interactive models used inside lessons. Badges tell you whether a view shows exact Go behavior or a conceptual model.</p>
      </div>
      {!items.length ? <Empty title="Visualizers are being built" /> : (
        <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
          <ul className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5" aria-label="Visualizations">
            {items.map((x, i) => (
              <li key={i} className="shrink-0"><button type="button" onClick={() => setSel(i)} aria-current={i === sel} className={'w-full rounded-lg px-3 py-1.5 text-left text-sm ' + (i === sel ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2/60')}>{x.title}</button></li>
            ))}
          </ul>
          <div className="min-w-0">{it && <Viz key={sel} spec={it.spec} />}</div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Free playground
const HELLO = `package main

import "fmt"

func main() {
	fmt.Println("Hello, Gopher!")
}
`
export function PlaygroundPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <Eyebrow>Playground</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Scratchpad</h1>
        <p className="mt-1 text-ink-2">A single-file <code className="font-mono text-sm">package main</code> program, compiled and run by the real Go toolchain in an isolated sandbox: no network, no host files, limited CPU, memory and time. Your code is saved locally.</p>
      </div>
      <Playground initialCode={HELLO} draftKey="scratch" />
    </div>
  )
}

// ---------------------------------------------------------------- Settings
export function Settings() {
  useHashScroll()
  const s = useProgress()
  const [health, setHealth] = useState<Health | null | undefined>()
  const [msg, setMsg] = useState<string>()
  useEffect(() => { runnerHealth(true).then(setHealth) }, [])
  const exportData = () => {
    const { version, lessons, projects, challenges, srs, activity, activeDays, lastLessonId, drafts, theme, reduceMotion } = useProgress.getState()
    const blob = new Blob([JSON.stringify({ version, lessons, projects, challenges, srs, activity, activeDays, lastLessonId, drafts, theme, reduceMotion }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `go-academy-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const bookmarks = Object.entries(s.lessons).filter(([, l]) => l.bookmarked).map(([id]) => flatById[id]).filter(Boolean)
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div><Eyebrow>Settings</Eyebrow><h1 className="text-3xl font-semibold tracking-tight text-ink">Preferences & data</h1></div>
      <Card>
        <Eyebrow>Appearance</Eyebrow>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={s.theme === t} onClick={() => s.setTheme(t)} className={'rounded-lg border px-3 py-1.5 text-sm capitalize ' + (s.theme === t ? 'border-accent text-accent' : 'border-line text-ink-2')}>{t}</button>)}
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={s.reduceMotion} onChange={(e) => s.setReduceMotion(e.target.checked)} className="accent-[var(--accent)]" />Reduce motion (also follows your OS setting)</label>
      </Card>
      <Card>
        <Eyebrow>Go runner</Eyebrow>
        {health === undefined ? <p className="text-sm text-ink-3">Checking…</p> : health?.ok ? <p className="text-sm text-ok">● Connected · {health.go} · sandbox: {health.sandbox}</p> : <p className="text-sm text-err">○ Not reachable. Start it with <code className="font-mono">scripts/start.sh</code> (or <code className="font-mono">scripts/dev.sh</code> while developing). Lessons still work; running code and checking exercises need the runner.</p>}
      </Card>
      <Card>
        <Eyebrow>Bookmarks</Eyebrow>
        {bookmarks.length ? <ul className="space-y-1 text-sm">{bookmarks.map((f) => <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="text-ink hover:text-accent">★ {f.meta.title}</Link></li>)}</ul> : <p className="text-sm text-ink-3">Bookmark lessons from their header.</p>}
      </Card>
      <Card>
        <div id="badges" className="scroll-mt-20"><Eyebrow>Badges</Eyebrow></div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {badges(s).map((b) => <li key={b.id} className={'rounded-lg border px-3 py-2 text-sm ' + (b.earned ? 'border-ok/40 text-ink' : 'border-dashed border-line text-ink-3')}><span className="font-medium">{b.earned ? '★' : '☆'} {b.title}</span><span className="block text-xs text-ink-3">{b.description}</span></li>)}
        </ul>
      </Card>
      <Card>
        <Eyebrow>Your data</Eyebrow>
        <p className="text-sm text-ink-2">Progress is stored only in this browser ({readyLessons.length} lessons tracked). Export it to back it up or move it to another browser.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={exportData} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-surface-2">Export JSON</button>
          <label className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-surface-2">Import JSON
            <input type="file" accept="application/json" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { s.importData(await f.text()); setMsg('Imported.') } catch (err) { setMsg('Import failed: ' + (err as Error).message) } }} />
          </label>
          <button type="button" onClick={() => { if (confirm('Erase all progress, drafts and settings in this browser? This cannot be undone.')) { s.reset(); setMsg('Progress reset.') } }} className="rounded-lg border border-err/40 px-3 py-1.5 text-sm text-err hover:bg-err/5">Reset progress</button>
        </div>
        {msg && <p className="mt-2 text-sm text-ink-2" role="status">{msg}</p>}
      </Card>
    </div>
  )
}

export function NotFound() {
  return <div className="mx-auto max-w-xl"><Empty title="Page not found"><Link to="/" className="text-accent hover:underline">Go to the dashboard</Link></Empty></div>
}
