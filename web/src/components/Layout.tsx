import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { search, useSearchCorpus, type Hit } from '../lib/search.ts'
import { dueReviews, rankOf, streakOf, xpOf } from '../lib/stats.ts'

const NAV = [
  { to: '/', label: 'Dashboard', icon: '◧', end: true },
  { to: '/roadmap', label: 'Roadmap', icon: '◇' },
  { to: '/projects', label: 'Projects', icon: '▣' },
  { to: '/challenges', label: 'Design challenges', icon: '✎' },
  { to: '/labs', label: 'Labs', icon: '⚗' },
  { to: '/review', label: 'Review', icon: '↻' },
  { to: '/playground', label: 'Playground', icon: '▷' },
  { to: '/lab', label: 'Visual gallery', icon: '◎' },
  { to: '/glossary', label: 'Glossary', icon: 'Aa' },
  { to: '/reference', label: 'Quick reference', icon: '≡' },
  { to: '/settings', label: 'Settings', icon: '⚙' },
]

function useThemeEffect() {
  const theme = useProgress((s) => s.theme)
  const reduce = useProgress((s) => s.reduceMotion)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches))
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
  useEffect(() => { document.documentElement.classList.toggle('reduce-motion', reduce) }, [reduce])
}

const kindLabel: Record<Hit['kind'], string> = { challenge: 'Challenge', lab: 'Lab', lesson: 'Lesson', planned: 'Planned', module: 'Module', level: 'Level', project: 'Project', glossary: 'Term', reference: 'Reference', exercise: 'Exercise' }

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  useSearchCorpus(open)
  const hits = q.trim() ? search(q, 12) : []
  useEffect(() => { if (open) { setQ(''); setSel(0); setTimeout(() => input.current?.focus(), 0) } }, [open])
  if (!open) return null
  const go = (h?: Hit) => { if (!h) { if (q.trim()) nav(`/search?q=${encodeURIComponent(q)}`); onClose(); return } nav(h.href); onClose() }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Search" className="w-full max-w-xl overflow-hidden rounded-xl border border-line bg-surface shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
            else if (e.key === 'Enter') go(hits[sel])
          }}
          placeholder="Search lessons, concepts, packages, syntax…"
          aria-label="Search"
          aria-controls="palette-results"
          className="w-full border-b border-line bg-transparent px-4 py-3.5 text-[15px] text-ink outline-none placeholder:text-ink-3"
        />
        <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
          {q.trim() && hits.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-3">No results for “{q}”.</li>}
          {hits.map((h, i) => (
            <li key={h.href + h.title + i} role="option" aria-selected={i === sel}>
              <button type="button" onMouseEnter={() => setSel(i)} onClick={() => go(h)} className={'flex w-full items-baseline gap-3 px-4 py-2 text-left ' + (i === sel ? 'bg-accent-soft/60' : '')}>
                <span className="w-16 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-ink-3">{kindLabel[h.kind]}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{h.title}</span>
                  <span className="block truncate text-xs text-ink-3">{h.subtitle}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex justify-between border-t border-line px-4 py-2 text-[11px] text-ink-3">
          <span>↑↓ navigate · ↵ open · esc close</span>
          {q.trim() && <button type="button" className="text-accent hover:underline" onClick={() => go()}>All results →</button>}
        </div>
      </div>
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  useThemeEffect()
  const [palette, setPalette] = useState(false)
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  const s = useProgress()
  const rank = rankOf(xpOf(s))
  const streak = streakOf(s)
  const due = dueReviews(s).length
  const setTheme = useProgress((x) => x.setTheme)
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setPalette(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => { setMenu(false); window.scrollTo(0, 0) }, [loc.pathname])

  const nav = (
    <nav aria-label="Main" className="space-y-0.5">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => 'flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm ' + (isActive ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2/60 hover:text-ink')}>
          <span aria-hidden className="w-4 text-center text-[12px] text-ink-3">{n.icon}</span>
          {n.label}
          {n.to === '/review' && due > 0 && <span className="ml-auto rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white dark:text-bg">{due}</span>}
        </NavLink>
      ))}
    </nav>
  )

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4">
          <button type="button" className="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 lg:hidden" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>☰</button>
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight text-ink">
            <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent font-mono text-xs font-bold text-white dark:text-bg">Go</span>
            <span className="hidden sm:inline">Go Academy</span>
          </Link>
          <button type="button" onClick={() => setPalette(true)} className="ml-2 flex flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-left text-sm text-ink-3 hover:border-ink-3/40 sm:max-w-sm" aria-label="Search (Ctrl+K)">
            <span aria-hidden>⌕</span> Search…
            <kbd className="ml-auto hidden rounded border border-line px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-3 text-xs text-ink-2">
            <span className="hidden items-center gap-1 md:flex" title={`Current streak ${streak.streak} days (best ${streak.best})`}>
              <span aria-hidden className={streak.activeToday ? 'text-e-req' : 'text-ink-3'}>▲</span>{streak.streak}<span className="sr-only">day streak</span><span aria-hidden className="text-ink-3">d</span>
            </span>
            <span className="hidden md:inline" title={`${rank.xp} XP`}>{rank.xp} XP · <span className="text-ink-3">{rank.name}</span></span>
            <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} className="rounded-md p-1.5 hover:bg-surface-2" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>{dark ? '☀' : '☾'}</button>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1400px]">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-56 shrink-0 overflow-y-auto border-r border-line px-3 py-5 lg:block">{nav}</aside>
        {menu && (
          <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setMenu(false)}>
            <aside className="h-full w-64 border-r border-line bg-bg px-3 py-5" onClick={(e) => e.stopPropagation()}>{nav}</aside>
          </div>
        )}
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:py-8">{children}</main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  )
}
