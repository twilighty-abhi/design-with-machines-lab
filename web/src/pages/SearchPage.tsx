import { Link, useSearchParams } from 'react-router-dom'
import { search, useSearchCorpus } from '../lib/search.ts'
import { Empty, PageHeader, Pill } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const ready = useSearchCorpus()
  const hits = search(q, 100)
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Search" lead="Find lessons, exercises, projects, challenges, labs, glossary terms and reference entries. Type a word, a symbol or a function name." />
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
        <input autoFocus value={q} onChange={(e) => setParams({ q: e.target.value }, { replace: true })} aria-label="Search query" placeholder="goroutine, :=, strconv.Atoi, defer…" className="w-full rounded-xl border border-line bg-surface py-3 pl-11 pr-3.5 text-base text-ink shadow-card placeholder:text-ink-3" />
      </div>
      {q ? <p className="text-sm text-ink-3" role="status">{!ready && !hits.length ? 'Searching…' : `${hits.length} result${hits.length === 1 ? '' : 's'} for “${q}”`}</p> : <p className="text-sm text-ink-3">Try <Link to="/search?q=goroutine" className="text-accent-ink hover:underline">goroutine</Link>, <Link to="/search?q=defer" className="text-accent-ink hover:underline">defer</Link> or <Link to="/search?q=slice" className="text-accent-ink hover:underline">slice</Link>.</p>}
      {q && ready && !hits.length && <Empty title="No results">Check the spelling or try a shorter word. The <Link to="/glossary" className="text-accent-ink hover:underline">glossary</Link> lists every term.</Empty>}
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
