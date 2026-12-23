import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { glossary, reference } from '../content/catalog.ts'
import { useProgress } from '../store/progress.ts'
import { badges, dueReviews, recommendNext } from '../lib/stats.ts'
import { flatById, readyLessons } from '../lib/course.ts'
import { useLesson } from '../lib/useLesson.ts'
import { search, useSearchCorpus } from '../lib/search.ts'
import { runnerHealth, type Health } from '../lib/runner.ts'
import { Button, ButtonLink, Card, Empty, Eyebrow, PageHeader, Pill, ProgressBar, buttonClass, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { TEXT_SIZES, usePrefs } from '../components/prefs.ts'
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
  const answered = qs.filter(({ i }) => answers[i] !== undefined).length

  if (lesson)
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <button type="button" onClick={() => { setActive(undefined); setAnswers({}) }} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink"><Icon name="arrowLeft" size={16} />Back to reviews</button>
        <PageHeader eyebrow="Review" title={lesson.title} lead="Answer each question from memory, without looking at the lesson. Only your first answer to each question counts." />
        <div className="sticky top-16 z-10 -mt-3 rounded-xl border border-line bg-surface px-4 py-2.5 shadow-card">
          <p className="mb-1.5 flex items-center justify-between gap-3 text-sm text-ink-2"><span><span className="font-semibold text-ink">{answered} of {qs.length}</span> answered</span><span className="text-ink-3">{finished ? 'Done. Save your review below.' : `${qs.length - answered} to go`}</span></p>
          <ProgressBar value={qs.length ? answered / qs.length : 0} label="Questions answered" />
        </div>
        {qs.map(({ q, i }, k) => (
          <QuestionCard key={i} q={q} index={k} status={answers[i] !== undefined ? { correct: answers[i], attempts: 1 } : undefined} onAnswer={(c) => setAnswers((a) => (a[i] === undefined ? { ...a, [i]: c } : a))} />
        ))}
        {finished && (
          <Card>
            <Eyebrow>Result</Eyebrow>
            <p className="text-lg font-semibold text-ink">{firstTry} of {qs.length} correct on the first try</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">{firstTry / qs.length >= 0.8 ? 'Solid. The next review will be further out.' : 'This one needs another pass. It will come back tomorrow. Re-read the lesson sections you missed.'}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => { s.reviewLesson(lesson.id, firstTry / qs.length); setActive(undefined); setAnswers({}) }}><Icon name="check" size={16} />Save review</Button>
              <ButtonLink to={`/lesson/${lesson.id}`} variant="ghost">Open lesson</ButtonLink>
            </div>
          </Card>
        )}
      </div>
    )

  const Row = ({ id, tag, primary }: { id: string; tag: string; primary?: boolean }) => {
    const f = flatById[id]
    const c = s.srs[id]
    return (
      <li className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">{f.meta.title}</span><span className="block text-sm text-ink-3">{f.module.title}{c && ` · interval ${c.intervalDays} d · ${c.reps} successful reviews`}</span></span>
        <Pill tone={tag === 'due' ? 'accent' : 'warn'}>{tag === 'due' ? 'Due now' : 'Marked for revision'}</Pill>
        <Button variant={primary ? 'primary' : 'ghost'} size="sm" onClick={() => setActive(id)}>{primary ? 'Start review' : 'Review'}<Icon name="arrowRight" size={15} /></Button>
      </li>
    )
  }
  const upcoming = Object.entries(s.srs).filter(([id, c]) => c.due > Date.now() && flatById[id]?.summary).sort((a, b) => a[1].due - b[1].due)
  const next = recommendNext(s)
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <PageHeader eyebrow="Spaced repetition" title="Review" lead="Finished lessons come back here as a short quiz of up to 4 questions: sooner if you struggled, later if you answered well. Start with whatever is due now." />
      <Card className={due.length ? 'border-accent/40 bg-accent-soft/40' : ''}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-lg font-semibold text-ink">{due.length ? `${due.length} lesson${due.length === 1 ? '' : 's'} due for review` : 'Nothing is due right now'}</p>
            <p className="mt-0.5 text-sm text-ink-2">{due.length ? 'Each review takes about two minutes. Answer from memory.' : upcoming.length ? `Next review: ${flatById[upcoming[0][0]].meta.title}, on ${new Date(upcoming[0][1].due).toLocaleDateString()}.` : 'Reviews appear here the day after you complete a lesson.'}</p>
          </div>
          {due.length > 0 && <Button size="lg" onClick={() => setActive(due[0])}>Start reviewing<Icon name="arrowRight" size={17} /></Button>}
        </div>
      </Card>
      <section>
        <h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[0.07em] text-ink-3">Due now ({due.length})</h2>
        {due.length ? <ul className="space-y-2">{due.map((id, k) => <Row key={id} id={id} tag="due" primary={k === 0} />)}</ul> : (
          <Empty title="You are caught up">
            <p className="mx-auto max-w-md">When you complete a lesson it is scheduled for review, first after a day and then at longer intervals. Until then, keep learning.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {next && <ButtonLink to={`/lesson/${next.meta.id}`}>Next lesson: {next.meta.title}</ButtonLink>}
              <ButtonLink to="/roadmap" variant="ghost">Open the roadmap</ButtonLink>
            </div>
          </Empty>
        )}
      </section>
      {flagged.length > 0 && <section><h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[0.07em] text-ink-3">Marked for revision ({flagged.length})</h2><ul className="space-y-2">{flagged.map((id) => <Row key={id} id={id} tag="flagged" />)}</ul></section>}
      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[0.07em] text-ink-3">Coming up</h2>
          <ul className="card divide-y divide-line text-sm">{upcoming.slice(0, 10).map(([id, c]) => <li key={id} className="flex justify-between gap-4 px-4 py-2.5 text-ink-2"><span className="min-w-0">{flatById[id].meta.title}</span><span className="shrink-0 text-ink-3">{new Date(c.due).toLocaleDateString()}</span></li>)}</ul>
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
      <PageHeader eyebrow="Glossary" title="Go terminology" lead="Short definitions of the terms used in the lessons. Type to filter, or jump to a letter." />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${glossary.length} terms…`} aria-label="Filter glossary" className="w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-[0.9375rem] text-ink placeholder:text-ink-3" />
      {!glossary.length && <Empty title="Glossary is being written" />}
      <nav aria-label="Letters" className="flex flex-wrap gap-1 text-sm">{letters.map((l) => <a key={l} href={`#letter-${l}`} className="inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">{l}</a>)}</nav>
      <dl className="space-y-2">
        {terms.map((g, i) => {
          const first = i === 0 || terms[i - 1].term[0].toUpperCase() !== g.term[0].toUpperCase()
          return (
            <div key={g.id}>
              {first && <p id={`letter-${g.term[0].toUpperCase()}`} className="scroll-mt-20 pt-4 pb-1 font-mono text-sm font-semibold text-ink-3">{g.term[0].toUpperCase()}</p>}
              <div id={g.id} className={'scroll-mt-20 rounded-xl border px-4 py-3 ' + (hash === g.id ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface shadow-card')}>
                <dt className="font-semibold text-ink">{g.term}</dt>
                <dd>
                  <Markdown text={g.definition} className="text-[0.9375rem]" />
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {g.lessons?.filter((l) => flatById[l]).map((l) => <Link key={l} to={`/lesson/${l}`} className="text-accent-ink hover:underline">{flatById[l].meta.title}</Link>)}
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
        <PageHeader eyebrow="Quick reference" title="Go at a glance" lead="Syntax and commands to look up while you write code. Pick a section, then copy what you need." />
        {reference.length > 0 && <nav aria-label="Jump to section" className="-mt-2 flex flex-wrap gap-1.5 lg:hidden">{reference.map((s) => <a key={s.id} href={`#${s.id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-sm text-ink-2 hover:border-ink-3/50 hover:text-ink">{s.title}</a>)}</nav>}
        {!reference.length && <Empty title="Reference is being written" />}
        {reference.map((sec) => (
          <section key={sec.id} id={sec.id} className="scroll-mt-20">
            <h2 className="mb-3 flex items-baseline justify-between gap-3 border-b border-line pb-2 text-xl font-semibold tracking-tight text-ink">{sec.title}<span className="text-xs font-normal text-ink-3">{sec.items.length} item{sec.items.length === 1 ? '' : 's'}</span></h2>
            <div className="space-y-3">
              {sec.items.map((it) => (
                <div key={it.title} className="card p-4">
                  <h3 className="font-semibold text-ink">{it.title}</h3>
                  {it.description && <Markdown text={it.description} className="mt-0.5 text-[0.9375rem]" />}
                  {it.code && <div className="mt-2"><CodeBlock code={it.code} lang={/^\s*(go |\$ )/.test(it.code) ? 'text' : 'go'} compact /></div>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <nav aria-label="Sections" className="sticky top-20 hidden max-h-[calc(100vh-6rem)] w-48 shrink-0 self-start overflow-y-auto lg:block">
        <Eyebrow>On this page</Eyebrow>
        <ul className="space-y-0.5 border-l border-line text-sm">{reference.map((s) => <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-ink-2 hover:border-accent hover:text-ink">{s.title}</a></li>)}</ul>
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
      <PageHeader title="Search" lead="Find lessons, glossary terms and reference entries. Type a word, a symbol or a function name." />
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
        <input autoFocus value={q} onChange={(e) => setParams({ q: e.target.value }, { replace: true })} aria-label="Search query" placeholder="goroutine, :=, strconv.Atoi, defer…" className="w-full rounded-xl border border-line bg-surface py-3 pl-11 pr-3.5 text-base text-ink shadow-card placeholder:text-ink-3" />
      </div>
      {q ? <p className="text-sm text-ink-3" role="status">{hits.length} result{hits.length === 1 ? '' : 's'} for “{q}”</p> : <p className="text-sm text-ink-3">Try <Link to="/search?q=goroutine" className="text-accent-ink hover:underline">goroutine</Link>, <Link to="/search?q=defer" className="text-accent-ink hover:underline">defer</Link> or <Link to="/search?q=slice" className="text-accent-ink hover:underline">slice</Link>.</p>}
      {q && !hits.length && <Empty title="No results">Check the spelling or try a shorter word. The <Link to="/glossary" className="text-accent-ink hover:underline">glossary</Link> lists every term.</Empty>}
      <ul className="space-y-2">
        {hits.map((h, i) => (
          <li key={i}><Link to={h.href} className="card group block px-4 py-3.5 transition-colors hover:border-accent/60">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><Pill className="capitalize">{h.kind}</Pill><span className="min-w-0 font-semibold text-ink group-hover:text-accent-ink">{h.title}</span></span>
            {h.subtitle && <span className="mt-1 block text-sm text-ink-3">{h.subtitle}</span>}
            {h.snippet && <span className="mt-1 block text-sm leading-relaxed text-ink-2">{h.snippet}</span>}
          </Link></li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------- Lab (visualization gallery)
export function Lab() {
  const items = [...galleryA, ...galleryB, ...galleryC, ...archGallery, ...distGallery, ...dbGallery, ...scaleGallery, ...cloudGallery]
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
      <PageHeader eyebrow="Playground" title="Scratchpad" lead={<>Write a single-file <code className="font-mono text-sm">package main</code> program and press Run. The real Go toolchain compiles and runs it in a sandbox with no network, no host files and limited CPU, memory and time. Your code is saved in this browser.</>} />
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
  const prefs = usePrefs()
  const allBadges = badges(s)
  const earned = allBadges.filter((b) => b.earned)
  const optRow = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0'
  const segClass = (on: boolean) => cx('inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 py-1.5 text-sm font-medium', on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink')
  const sizeLabel = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' } as const
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow="Settings" title="Preferences & data" lead="Change how the app looks and reads, check the Go runner, and back up or reset your progress. Changes apply straight away." />
      <Card>
        <Eyebrow>Appearance</Eyebrow>
        <div className="divide-y divide-line">
          <div className={optRow}>
            <div className="min-w-0 flex-1 basis-56"><p className="font-medium text-ink">Theme</p><p className="text-sm text-ink-3">System follows the light or dark setting of your device.</p></div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Theme">
              {(['system', 'light', 'dark'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={s.theme === t} onClick={() => s.setTheme(t)} className={segClass(s.theme === t) + ' capitalize'}>{s.theme === t && <Icon name="check" size={14} />}{t}</button>)}
            </div>
          </div>
          <div className={optRow}>
            <div className="min-w-0 flex-1 basis-56"><p className="font-medium text-ink">Text size</p><p className="text-sm text-ink-3">Scales lesson text and the whole app. You can also press + or - on any page.</p></div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Text size">
              {TEXT_SIZES.map((t) => <button key={t} type="button" role="radio" aria-checked={prefs.textSize === t} onClick={() => prefs.setTextSize(t)} className={segClass(prefs.textSize === t)}>{prefs.textSize === t && <Icon name="check" size={14} />}{sizeLabel[t]}</button>)}
            </div>
          </div>
          <label className={optRow + ' cursor-pointer'}>
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">Focus mode</span><span className="block text-sm text-ink-3">Hides the side menu so only the lesson is on screen. Shortcut: f.</span></span>
            <input type="checkbox" checked={prefs.focus} onChange={(e) => prefs.setFocus(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
          <label className={optRow + ' cursor-pointer'}>
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">Wrap long code lines</span><span className="block text-sm text-ink-3">Breaks long lines in code blocks instead of scrolling sideways.</span></span>
            <input type="checkbox" checked={prefs.wrapCode} onChange={(e) => prefs.setWrapCode(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
          <label className={optRow + ' cursor-pointer'}>
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">Reduce motion</span><span className="block text-sm text-ink-3">Turns off animations and transitions. Also follows your OS setting.</span></span>
            <input type="checkbox" checked={s.reduceMotion} onChange={(e) => s.setReduceMotion(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
        </div>
      </Card>
      <Card>
        <Eyebrow>Go runner</Eyebrow>
        <p className="mb-2 text-sm text-ink-3">The local service that compiles and runs your Go code for the playground and exercises.</p>
        {health === undefined ? <p className="text-sm text-ink-3">Checking…</p> : health?.ok ? <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><Pill tone="ok"><Icon name="check" size={13} />Connected</Pill>{health.go} · sandbox: {health.sandbox}</p> : <div className="text-sm leading-relaxed text-ink-2"><Pill tone="err"><Icon name="x" size={13} />Not reachable</Pill><p className="mt-2">Start it with <code className="font-mono">scripts/start.sh</code> (or <code className="font-mono">scripts/dev.sh</code> while developing). Lessons still work; running code and checking exercises need the runner.</p></div>}
      </Card>
      <Card>
        <Eyebrow>Bookmarks</Eyebrow>
        <p className="mb-2 text-sm text-ink-3">Lessons you saved to come back to.</p>
        {bookmarks.length ? <ul className="space-y-0.5">{bookmarks.map((f) => <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="-mx-2 block rounded-md px-2 py-1.5 text-ink hover:bg-surface-2 hover:text-accent-ink">★ {f.meta.title}</Link></li>)}</ul> : <p className="text-sm text-ink-2">No bookmarks yet. Use the bookmark button in a lesson's header to add one.</p>}
      </Card>
      <Card>
        <div id="badges" className="scroll-mt-20"><Eyebrow>Badges</Eyebrow></div>
        <p className="mb-3 text-sm text-ink-3">Earned by completing lessons, exercises and projects. {earned.length} of {allBadges.length} earned.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {allBadges.map((b) => <li key={b.id} className={'rounded-lg border px-3 py-2.5 ' + (b.earned ? 'border-ok/40 bg-ok/5 text-ink' : 'border-dashed border-line text-ink-2')}><span className="flex items-center justify-between gap-2"><span className="font-medium">{b.earned ? '★' : '☆'} {b.title}</span><Pill tone={b.earned ? 'ok' : 'neutral'}>{b.earned ? 'Earned' : 'Not yet'}</Pill></span><span className="mt-0.5 block text-sm text-ink-3">{b.description}</span></li>)}
        </ul>
      </Card>
      <Card>
        <Eyebrow>Your data</Eyebrow>
        <p className="text-sm leading-relaxed text-ink-2">Progress is stored only in this browser ({readyLessons.length} lessons tracked). Export it to back it up or move it to another browser.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="ghost" onClick={exportData}>Export JSON</Button>
          <label className={buttonClass('ghost') + ' cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-accent'}>Import JSON
            <input type="file" accept="application/json" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { s.importData(await f.text()); setMsg('Imported.') } catch (err) { setMsg('Import failed: ' + (err as Error).message) } }} />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="min-w-0 flex-1 basis-56 text-sm text-ink-3"><span className="block font-medium text-ink">Reset progress</span>Erases all progress, drafts and settings in this browser. This cannot be undone, so export first.</p>
          <Button variant="ghost" className="border-err/40 text-err hover:border-err/60 hover:bg-err/5 hover:text-err" onClick={() => { if (confirm('Erase all progress, drafts and settings in this browser? This cannot be undone.')) { s.reset(); setMsg('Progress reset.') } }}><Icon name="warn" size={16} />Reset progress</Button>
        </div>
        {msg && <p className="mt-3 text-sm text-ink-2" role="status">{msg}</p>}
      </Card>
    </div>
  )
}

export function NotFound() {
  return <div className="mx-auto max-w-xl"><Empty title="Page not found"><p>This address does not match any page. Check the link, or start again from the dashboard.</p><div className="mt-4 flex flex-wrap justify-center gap-2"><ButtonLink to="/">Go to the dashboard</ButtonLink><ButtonLink to="/search" variant="ghost">Search</ButtonLink></div></Empty></div>
}
