/**
 * One cheatsheet: a dense, printable page for one part of the course. Sections (one per story)
 * hold cards laid out in columns; a sticky table of contents tracks where you are.
 */
import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Cheatsheet } from '../types/cheatsheet.ts'
import { cheatsheetParts, loadCheatsheet, sectionSlug } from '../content/cheatsheets/load.ts'
import { storyEntries, storyParts } from '../content/stories/catalog.ts'
import { Button, Empty, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { CheatCardView, isWide } from '../viz/cheatsheet/Blocks.tsx'
import { useHashScroll } from './useHashScroll.ts'
import '../viz/cheatsheet/cheatsheet.css'

export default function CheatsheetPage() {
  const { part = '' } = useParams()
  const [loaded, setLoaded] = useState<{ part: string; sheet: Cheatsheet | null } | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadCheatsheet(part).then((c) => { if (live) setLoaded({ part, sheet: c ?? null }) }, () => { if (live) setLoaded({ part, sheet: null }) })
    return () => { live = false }
  }, [part])
  const sheet = loaded?.part === part ? loaded.sheet : undefined
  useEffect(() => { if (sheet) document.title = `${sheet.title} · Cheatsheets` }, [sheet])

  if (sheet === undefined) return <div className="mx-auto max-w-7xl space-y-4"><div className="h-20 animate-pulse rounded-xl bg-surface-2" /><div className="h-[28rem] animate-pulse rounded-xl bg-surface-2" aria-label="Loading cheatsheet" /></div>
  if (sheet === null) {
    return (
      <div className="mx-auto max-w-3xl">
        <Empty title="This cheatsheet is not written yet">
          <Link to="/cheatsheets" className="text-accent-ink hover:underline">Back to all cheatsheets</Link>
        </Empty>
      </div>
    )
  }
  return <SheetView key={sheet.part} sheet={sheet} />
}

function SheetView({ sheet }: { sheet: Cheatsheet }) {
  useHashScroll(true)
  const sections = sheet.sections.map((s) => ({ ...s, slug: sectionSlug(s.title) }))
  const [active, setActive] = useState(sections[0]?.slug ?? '')
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.slug)).filter((e): e is HTMLElement => !!e)
    if (!els.length) return
    // The current section is the last one whose top has passed the upper third of the screen; at
    // the very bottom of the page it is the last section, even if that one is too short to reach
    // the line. Worked out on scroll (once per frame), so a jump straight to any section is right.
    let raf = 0
    const update = () => {
      raf = 0
      const line = window.innerHeight * 0.3
      let cur = els[0].id
      for (const el of els) if (el.getBoundingClientRect().top <= line) cur = el.id
      const d = document.documentElement
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= d.scrollHeight - 2) cur = els[els.length - 1].id
      setActive(cur)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll) }
    // sections are derived from the sheet, which never changes for this view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet])

  const part = storyParts.find((p) => p.id === sheet.part)
  const cards = sheet.sections.reduce((n, s) => n + s.cards.length, 0)
  const pos = cheatsheetParts.indexOf(sheet.part)
  const prev = pos > 0 ? cheatsheetParts[pos - 1] : undefined
  const next = pos >= 0 ? cheatsheetParts[pos + 1] : undefined
  const partTitle = (id: string) => storyParts.find((p) => p.id === id)?.title ?? id

  return (
    <div className="cs-page mx-auto max-w-[88rem]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="cs-noprint mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">
            <Link to="/cheatsheets" className="hover:text-accent-ink">Cheatsheets</Link>
            <span aria-hidden>/</span>
            <Link to={`/stories#${sheet.part}`} className="hover:text-accent-ink">{part?.title ?? sheet.part}</Link>
          </p>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{sheet.title}</h1>
          <p className="mt-1.5 max-w-3xl text-[0.9375rem] leading-relaxed text-ink-2">{sheet.blurb}</p>
        </div>
        <div className="cs-noprint flex items-center gap-3">
          <span className="text-xs tabular-nums text-ink-3">{sections.length} sections · {cards} cards</span>
          <Button variant="ghost" size="sm" onClick={() => window.print()} title="Print, or save as PDF"><Icon name="sheet" size={15} />Print</Button>
        </div>
      </header>

      <div className="cs-layout grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[12.5rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="cs-toc cs-noprint lg:sticky lg:top-20">
          <p className="mb-2 hidden text-xs font-semibold uppercase tracking-[0.07em] text-ink-3 lg:block">On this page</p>
          <ol className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:block lg:space-y-0.5 lg:overflow-visible lg:px-0 lg:pb-0">
            {sections.map((s, i) => (
              <li key={s.slug} className="shrink-0">
                <a
                  href={`#${s.slug}`}
                  aria-current={active === s.slug ? 'true' : undefined}
                  className={cx('flex items-baseline gap-2 whitespace-nowrap rounded-md border-l-2 border-transparent px-2 py-1 text-[0.8125rem] text-ink-2 hover:bg-surface-2 hover:text-ink lg:whitespace-normal', 'max-lg:rounded-full max-lg:border max-lg:border-line max-lg:bg-surface')}
                >
                  <span className="font-mono text-[0.6875rem] text-ink-3">{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0">{s.title}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="min-w-0 space-y-8">
          {sections.map((s, i) => {
            const story = s.story ? storyEntries.find((e) => e.id === s.story) : undefined
            return (
              <section key={s.slug} id={s.slug} aria-labelledby={`h-${s.slug}`} className="cs-section scroll-mt-1">
                <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-mono text-xs text-ink-3">{String(i + 1).padStart(2, '0')}</span>
                  <h2 id={`h-${s.slug}`} className="text-lg font-semibold tracking-tight text-ink">{s.title}</h2>
                  {s.story && (
                    <Link to={`/stories/${s.story}`} className="cs-noprint inline-flex items-center gap-1 text-xs font-medium text-accent-ink hover:underline">
                      <Icon name="stories" size={13} />Story: {story?.title ?? s.story}
                    </Link>
                  )}
                </div>
                {/* wide cards (big tables) first at full width, then the rest flowing in columns */}
                {s.cards.some(isWide) && <div className="cs-wides">{s.cards.filter(isWide).map((c, j) => <CheatCardView key={j} card={c} />)}</div>}
                {/* as many columns as there are cards (up to 3), so one or two cards never leave an empty band beside them */}
                {s.cards.some((c) => !isWide(c)) && (() => {
                  const rest = s.cards.filter((c) => !isWide(c))
                  return (
                    <div className={cx('cs-cols', rest.length === 1 && 'cs-solo')} style={{ '--cs-n': Math.min(3, rest.length) } as CSSProperties}>
                      {rest.map((c, j) => <CheatCardView key={j} card={c} />)}
                    </div>
                  )
                })()}
              </section>
            )
          })}

          <nav aria-label="More cheatsheets" className="cs-noprint flex flex-wrap items-stretch justify-between gap-3 border-t border-line pt-4">
            {prev ? (
              <Link to={`/cheatsheets/${prev}`} className="group min-w-0 rounded-xl px-3 py-2 hover:bg-surface-2">
                <span className="flex items-center gap-1 text-xs text-ink-3"><Icon name="arrowLeft" size={13} />Previous cheatsheet</span>
                <span className="block truncate font-medium text-ink group-hover:text-accent-ink">{partTitle(prev)}</span>
              </Link>
            ) : <span />}
            <Link to="/cheatsheets" className="self-center text-sm text-ink-3 hover:text-accent-ink">All cheatsheets</Link>
            {next ? (
              <Link to={`/cheatsheets/${next}`} className="group min-w-0 rounded-xl px-3 py-2 text-right hover:bg-surface-2">
                <span className="flex items-center justify-end gap-1 text-xs text-ink-3">Next cheatsheet<Icon name="arrowRight" size={13} /></span>
                <span className="block truncate font-medium text-ink group-hover:text-accent-ink">{partTitle(next)}</span>
              </Link>
            ) : <span />}
          </nav>
        </div>
      </div>
    </div>
  )
}
