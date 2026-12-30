/** Cheatsheets index: one dense, printable page per part of the course. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { cheatsheetParts, loadCheatsheetEntries, type CheatsheetEntry } from '../content/cheatsheets/load.ts'
import { storyParts } from '../content/stories/catalog.ts'
import { Empty, PageHeader } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'

const SHOWN = 6

export default function Cheatsheets() {
  const [list, setList] = useState<CheatsheetEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    document.title = 'Cheatsheets'
    let live = true
    loadCheatsheetEntries().then((l) => { if (live) setList(l) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Cheatsheets"
        title="Each part of the course on one page"
        lead="Tables, numbers worth remembering, symptom → cause → fix rows and short Go snippets. Skim before an interview or an incident review, or print one and pin it up."
      />
      {failed && <Empty title="Cheatsheets could not be loaded">Reload the page to try again.</Empty>}
      {!failed && !cheatsheetParts.length && <Empty title="No cheatsheets yet">Cheatsheets are being written.</Empty>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list
          ? list.map((c) => <li key={c.part}><SheetCard c={c} /></li>)
          : cheatsheetParts.map((p) => <li key={p} aria-hidden className="h-56 animate-pulse rounded-[0.875rem] bg-surface-2" />)}
      </ul>
    </div>
  )
}

function SheetCard({ c }: { c: CheatsheetEntry }) {
  const pi = storyParts.findIndex((p) => p.id === c.part)
  const part = storyParts[pi]
  const cards = c.sections.reduce((n, s) => n + s.cards.length, 0)
  const more = c.sections.length - SHOWN
  return (
    <Link to={`/cheatsheets/${c.part}`} className="card group flex h-full flex-col p-4 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-accent/60">
      <p className="flex items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-ink-3">
        <span className="font-mono">{pi >= 0 ? String(pi + 1).padStart(2, '0') : '··'}</span>
        <span className="truncate">{part?.title ?? c.part}</span>
      </p>
      <h2 className="mt-1.5 flex items-center gap-2 font-semibold leading-snug text-ink group-hover:text-accent-ink">
        <Icon name="sheet" size={16} className="shrink-0 text-ink-3 group-hover:text-accent-ink" />{c.title}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-2">{c.blurb}</p>
      <ul className="mt-3 space-y-0.5 border-t border-line pt-2.5 text-[0.8125rem] text-ink-2">
        {c.sections.slice(0, SHOWN).map((s) => (
          <li key={s.slug} className="flex items-baseline gap-2">
            <span aria-hidden className="h-1 w-1 shrink-0 translate-y-[-0.15rem] rounded-full bg-ink-3/70" />
            <span className="min-w-0 truncate">{s.title}</span>
          </li>
        ))}
        {more > 0 && <li className="pl-3 text-xs text-ink-3">+{more} more</li>}
      </ul>
      <p className="mt-auto pt-3 text-xs tabular-nums text-ink-3">{c.sections.length} sections · {cards} cards</p>
    </Link>
  )
}
