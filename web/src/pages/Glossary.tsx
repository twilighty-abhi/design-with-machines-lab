import { useState } from 'react'
import { Link } from 'react-router-dom'
import { flatById } from '../lib/course.ts'
import { lessonsForTerm, useGlossary } from '../lib/glossary.ts'
import { Empty, PageHeader } from '../components/ui.tsx'
import { Markdown } from '../components/Markdown.tsx'
import { useHashScroll } from './useHashScroll.ts'

export default function Glossary() {
  const [q, setQ] = useState('')
  const { terms: glossary, error } = useGlossary()
  const hash = useHashScroll(!!glossary)
  if (error) return <div className="mx-auto max-w-3xl"><Empty title="The glossary failed to load">{error}. Reload the page to try again.</Empty></div>
  if (!glossary) return <div className="mx-auto h-40 max-w-3xl animate-pulse rounded-xl bg-surface-2" aria-label="Loading glossary" />
  const terms = glossary.filter((g) => !q || (g.term + ' ' + g.definition).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.term.localeCompare(b.term))
  const letters = [...new Set(terms.map((t) => t.term[0].toUpperCase()))]
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow="Glossary" title="Terminology" lead="Short definitions of the Go, system design and production terms used in the lessons. Type to filter, or jump to a letter." />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${glossary.length} terms…`} aria-label="Filter glossary" className="w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-[0.9375rem] text-ink placeholder:text-ink-3" />
      {!glossary.length && <Empty title="Glossary is being written" />}
      <nav aria-label="Letters" className="flex flex-wrap gap-1 text-sm">{letters.map((l) => <a key={l} href={`#letter-${l}`} className="inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">{l}</a>)}</nav>
      <dl className="space-y-2">
        {terms.map((g, i) => {
          const first = i === 0 || terms[i - 1].term[0].toUpperCase() !== g.term[0].toUpperCase()
          return (
            <div key={g.id}>
              {first && <p id={`letter-${g.term[0].toUpperCase()}`} className="pt-4 pb-1 font-mono text-sm font-semibold text-ink-3">{g.term[0].toUpperCase()}</p>}
              <div id={g.id} className={'rounded-xl border px-4 py-3 ' + (hash === g.id ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface shadow-card')}>
                <dt className="font-semibold text-ink">{g.term}</dt>
                <dd>
                  <Markdown text={g.definition} className="text-[0.9375rem]" />
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {lessonsForTerm(g.id).filter((l) => flatById[l]).map((l) => <Link key={l} to={`/lesson/${l}`} className="text-accent-ink hover:underline">{flatById[l].meta.title}</Link>)}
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
