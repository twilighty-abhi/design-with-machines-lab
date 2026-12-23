import { Link, useSearchParams } from 'react-router-dom'
import { search, useSearchCorpus } from '../lib/search.ts'

export default function SearchPage() {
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
