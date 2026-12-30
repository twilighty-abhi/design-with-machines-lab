import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { search, useSearchCorpus, type Hit } from '../lib/search.ts'
import { completion, dueReviews, rankOf, recommendNext, streakOf, xpOf } from '../lib/stats.ts'
import { flatById, neighbors } from '../lib/course.ts'
import { INSTALL_URL, STATIC_SITE } from '../lib/site.ts'
import { Icon, type IconName } from './icons.tsx'
import { Kbd, ProgressBar } from './ui.tsx'
import { TEXT_SIZES, usePrefs } from './prefs.ts'

/** Navigation grouped by what the learner wants to do, not by feature name. */
const NAV: { group: string; items: { to: string; label: string; icon: IconName; end?: boolean; keys?: string }[] }[] = [
  {
    group: 'Learn',
    items: [
      { to: '/', label: 'Home', icon: 'home', end: true, keys: 'g h' },
      { to: '/roadmap', label: 'Roadmap', icon: 'map', keys: 'g r' },
      { to: '/stories', label: 'Stories', icon: 'stories', keys: 'g s' },
      { to: '/thinking', label: 'Thinking toolkit', icon: 'brain', keys: 'g t' },
      { to: '/review', label: 'Review', icon: 'review', keys: 'g v' },
    ],
  },
  {
    group: 'Practice',
    items: [
      { to: '/practice', label: 'Practice', icon: 'target', keys: 'g x' },
      { to: '/playground', label: 'Playground', icon: 'play', keys: 'g p' },
      { to: '/projects', label: 'Projects', icon: 'build' },
      { to: '/challenges', label: 'Design challenges', icon: 'pencil' },
      { to: '/labs', label: 'Labs', icon: 'flask' },
    ],
  },
  {
    group: 'Look up',
    items: [
      { to: '/blueprints', label: 'Blueprints', icon: 'blueprint', keys: 'g b' },
      { to: '/cheatsheets', label: 'Cheatsheets', icon: 'sheet', keys: 'g c' },
      { to: '/glossary', label: 'Glossary', icon: 'book', keys: 'g g' },
      { to: '/reference', label: 'Quick reference', icon: 'list' },
      { to: '/lab', label: 'Visual gallery', icon: 'eye' },
    ],
  },
]
const GO_KEYS: Record<string, string> = Object.fromEntries(NAV.flatMap((g) => g.items).filter((i) => i.keys).map((i) => [i.keys!.slice(2), i.to]))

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

const kindLabel: Record<Hit['kind'], string> = { challenge: 'Challenge', lab: 'Lab', lesson: 'Lesson', planned: 'Planned', module: 'Module', level: 'Level', project: 'Project', glossary: 'Term', reference: 'Reference', exercise: 'Exercise', story: 'Story' }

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
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Search" className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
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
                <span className="w-16 shrink-0 text-xs font-semibold uppercase tracking-wide text-ink-3">{kindLabel[h.kind]}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{h.title}</span>
                  <span className="block truncate text-xs text-ink-3">{h.subtitle}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex justify-between border-t border-line px-4 py-2 text-xs text-ink-3">
          <span>↑↓ navigate · ↵ open · esc close</span>
          {q.trim() && <button type="button" className="text-accent hover:underline" onClick={() => go()}>All results →</button>}
        </div>
      </div>
    </div>
  )
}

const SHORTCUTS: [keys: string[], what: string][] = [
  [['/'], 'Search everything'],
  [['Ctrl', 'K'], 'Search everything'],
  [[']'], 'Next lesson (on a lesson page)'],
  [['['], 'Previous lesson (on a lesson page)'],
  [['f'], 'Focus mode: hide the side menu'],
  [['+'], 'Larger text'],
  [['-'], 'Smaller text'],
  [['g', 'h'], 'Go to Home'],
  [['g', 'r'], 'Go to Roadmap'],
  [['g', 'v'], 'Go to Review'],
  [['g', 'p'], 'Go to Playground'],
  [['g', 'g'], 'Go to Glossary'],
  [['?'], 'Show this list'],
]

function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="shortcuts-h" className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="shortcuts-h" className="font-semibold text-ink">Keyboard shortcuts</h2>
          <button ref={close} type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"><Icon name="close" /></button>
        </div>
        <dl className="divide-y divide-line/70 px-5 py-1 text-sm">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys.join('+')} className="flex items-center justify-between gap-4 py-2">
              <dt className="text-ink-2">{what}</dt>
              <dd className="flex shrink-0 gap-1">{keys.map((k) => <Kbd key={k}>{k}</Kbd>)}</dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-3">Inside a visualization: ← → step, Space play or pause, Home reset.</p>
      </div>
    </div>
  )
}

/** How far down the page the reader is, 0..1. Only measured on lesson pages. */
function useReadProgress(enabled: boolean, key: string) {
  const [p, setP] = useState(0)
  useEffect(() => {
    if (!enabled) { setP(0); return }
    let raf = 0
    const measure = () => {
      raf = 0
      const max = document.documentElement.scrollHeight - window.innerHeight
      setP(max > 0 ? Math.min(1, window.scrollY / max) : 0)
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (raf) cancelAnimationFrame(raf) }
  }, [enabled, key])
  return p
}

const iconBtn = 'inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink'

export function Layout({ children }: { children: ReactNode }) {
  useThemeEffect()
  const [palette, setPalette] = useState(false)
  const [menu, setMenu] = useState(false)
  const [help, setHelp] = useState(false)
  const loc = useLocation()
  const navigate = useNavigate()
  const s = useProgress()
  const rank = rankOf(xpOf(s))
  const streak = streakOf(s)
  const due = dueReviews(s).length
  const next = recommendNext(s)
  const setTheme = useProgress((x) => x.setTheme)
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  const { textSize, focus, setFocus, stepTextSize } = usePrefs()

  const lessonId = /^\/lesson\/([^/]+)/.exec(loc.pathname)?.[1]
  const onLesson = !!lessonId && !!flatById[lessonId]
  const read = useReadProgress(onLesson, loc.pathname)

  useEffect(() => { document.documentElement.dataset.text = textSize }, [textSize])
  useEffect(() => { document.documentElement.classList.toggle('focus-mode', focus) }, [focus])

  const pendingG = useRef(0)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setPalette(true); return }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (document.querySelector('[role="dialog"]')) return
      // Single-key shortcuts belong to the page only when focus is on the page itself, a link or a
      // plain button. Diagrams and other focusable widgets (the architecture lab uses f, + and -) keep their keys.
      const plain = t === document.body || t === document.documentElement || (/^(A|BUTTON|SUMMARY|MAIN)$/.test(t.tagName) && !t.closest('svg'))
      if (!plain) return
      const wasG = Date.now() - pendingG.current < 900
      pendingG.current = 0
      if (wasG && GO_KEYS[e.key]) { e.preventDefault(); navigate(GO_KEYS[e.key]); return }
      switch (e.key) {
        case '/': e.preventDefault(); setPalette(true); break
        case '?': e.preventDefault(); setHelp(true); break
        case 'g': pendingG.current = Date.now(); break
        case 'f': setFocus(!usePrefs.getState().focus); break
        case '+': case '=': stepTextSize(1); break
        case '-': stepTextSize(-1); break
        case ']': case '[': {
          if (!lessonId) break
          const n = neighbors(lessonId)
          const to = e.key === ']' ? n.next : n.prev
          if (to) navigate(`/lesson/${to.meta.id}`)
          break
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lessonId, navigate, setFocus, stepTextSize])
  useEffect(() => { setMenu(false); window.scrollTo({ top: 0, behavior: 'instant' }) }, [loc.pathname])

  const all = completion(s)
  const nextLevel = next && all.byLevel.find((l) => l.level.id === next.level.id)
  const started = Object.keys(s.lessons).length > 0

  const nav = (
    <div className="flex h-full flex-col gap-5">
      {next && (
        <Link to={`/lesson/${next.meta.id}`} className="group block rounded-xl border border-accent/30 bg-accent-soft/50 p-3 hover:border-accent">
          <p className="flex items-center justify-between text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-accent-ink">
            {started ? 'Continue' : 'Start here'}
            <Icon name="arrowRight" size={14} className="transition-transform group-hover:translate-x-0.5" />
          </p>
          <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-ink">{next.meta.title}</p>
          <p className="mt-0.5 truncate text-xs text-ink-3">{next.level.id.toUpperCase()} · {next.module.title}</p>
          {nextLevel && nextLevel.total > 0 && (
            <div className="mt-2 flex items-center gap-2">
              <ProgressBar value={nextLevel.done / nextLevel.total} label={`${next.level.id.toUpperCase()} progress`} className="flex-1" />
              <span className="text-[0.6875rem] tabular-nums text-ink-3">{nextLevel.done}/{nextLevel.total}</span>
            </div>
          )}
        </Link>
      )}
      <nav aria-label="Main" className="space-y-4">
        {NAV.map((g) => (
          <div key={g.group}>
            <p className="mb-1 px-3 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ink-3">{g.group}</p>
            <ul className="space-y-0.5">
              {g.items.map((n) => (
                <li key={n.to}>
                  <NavLink to={n.to} end={n.end} className={({ isActive }) => 'relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ' + (isActive ? 'bg-surface font-semibold text-ink shadow-card before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-accent' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}>
                    <Icon name={n.icon} size={17} className="text-ink-3" />
                    {n.label}
                    {n.to === '/review' && due > 0 && <span className="ml-auto rounded-full bg-accent px-1.5 py-px text-[0.6875rem] font-semibold text-on-accent" title={`${due} lesson${due === 1 ? '' : 's'} due for review`}>{due}<span className="sr-only"> due</span></span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="mt-auto space-y-0.5 border-t border-line pt-3">
        <NavLink to="/settings" className={({ isActive }) => 'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ' + (isActive ? 'bg-surface font-semibold text-ink shadow-card' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}>
          <Icon name="gear" size={17} className="text-ink-3" />Settings
        </NavLink>
        <button type="button" onClick={() => { setMenu(false); setHelp(true) }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface-2/70 hover:text-ink">
          <Icon name="keyboard" size={17} className="text-ink-3" />Shortcuts<span className="ml-auto"><Kbd>?</Kbd></span>
        </button>
      </div>
    </div>
  )

  const sizeIdx = TEXT_SIZES.indexOf(textSize)
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-3 sm:px-4">
          <button type="button" className={iconBtn + ' lg:hidden'} aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><Icon name="menu" size={20} /></button>
          <Link to="/" aria-label="Design with Machines Lab: home" className="flex items-center gap-2 font-semibold tracking-tight text-ink lg:w-[13.5rem]">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.6rem] bg-accent font-mono text-[0.6875rem] font-bold tracking-tighter text-on-accent">DwM</span>
            <span aria-hidden className="hidden sm:inline md:hidden">DwM Lab</span>
            <span className="hidden whitespace-nowrap text-sm md:inline">Design with Machines Lab</span>
          </Link>
          <button type="button" onClick={() => setPalette(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-left text-sm text-ink-3 shadow-card hover:border-ink-3/40 sm:max-w-md" aria-label="Search (Ctrl+K)">
            <Icon name="search" size={16} /><span className="truncate">Search lessons, terms, syntax…</span>
            <span className="ml-auto hidden sm:inline"><Kbd>/</Kbd></span>
          </button>
          <div className="ml-auto flex items-center gap-1 text-[0.8125rem] text-ink-2">
            {due > 0 && (
              <Link to="/review" className="mr-1 hidden items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 font-medium text-accent-ink hover:bg-accent-soft/70 md:flex">
                <Icon name="review" size={14} />{due} to review
              </Link>
            )}
            <span className="hidden items-center gap-1 rounded-full px-2 py-1 md:flex" title={`Current streak: ${streak.streak} day${streak.streak === 1 ? '' : 's'} (best ${streak.best})${streak.activeToday ? '' : '. Learn something today to keep it.'}`}>
              <Icon name="flame" size={15} className={streak.activeToday ? 'text-e-req' : 'text-ink-3'} />
              <span className="tabular-nums font-medium">{streak.streak}</span><span className="sr-only">day streak</span>
            </span>
            <span className="mr-1 hidden items-center gap-1 rounded-full px-2 py-1 md:flex" title={rank.next ? `${rank.name}: ${rank.xp} XP, ${rank.next - rank.xp} XP to ${rank.nextName}` : `${rank.name}: ${rank.xp} XP`}>
              <Icon name="bolt" size={15} className="text-e-func" />
              <span className="tabular-nums font-medium">{rank.xp}</span><span className="text-ink-3">XP</span>
            </span>
            <div className="hidden items-center rounded-lg border border-line bg-surface sm:flex" role="group" aria-label="Text size">
              <button type="button" onClick={() => stepTextSize(-1)} disabled={sizeIdx === 0} aria-label="Smaller text" className="h-8 w-8 rounded-l-lg text-xs font-semibold hover:bg-surface-2 disabled:opacity-35">A</button>
              <span aria-hidden className="h-4 w-px bg-line" />
              <button type="button" onClick={() => stepTextSize(1)} disabled={sizeIdx === TEXT_SIZES.length - 1} aria-label="Larger text" className="h-8 w-8 rounded-r-lg text-base font-semibold hover:bg-surface-2 disabled:opacity-35">A</button>
            </div>
            <button type="button" onClick={() => setFocus(!focus)} aria-pressed={focus} title="Focus mode (f)" aria-label="Focus mode" className={iconBtn + ' max-lg:hidden ' + (focus ? 'bg-accent-soft text-accent-ink' : '')}><Icon name="focus" /></button>
            <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} className={iconBtn} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}><Icon name={dark ? 'sun' : 'moon'} /></button>
          </div>
        </div>
        {onLesson && (
          <div className="absolute inset-x-0 -bottom-px h-[3px]" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(read * 100)}>
            <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${read})` }} />
          </div>
        )}
      </header>
      <div className="mx-auto flex max-w-[1400px]">
        <aside data-chrome="sidebar" className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-60 shrink-0 overflow-y-auto border-r border-line px-3 py-4 lg:block">{nav}</aside>
        {menu && (
          <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMenu(false)}>
            <aside className="h-full w-72 max-w-[85vw] overflow-y-auto border-r border-line bg-bg px-3 py-4 shadow-pop" onClick={(e) => e.stopPropagation()}>{nav}</aside>
          </div>
        )}
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:py-8">
          {STATIC_SITE && (
            <p className="mb-6 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
              You're on the web version: lessons, labs and quizzes work, but Go code doesn't run here. <a href={INSTALL_URL} target="_blank" rel="noreferrer" className="font-medium text-accent-ink hover:underline">Install Design with Machines Lab ↗</a> to run code and check exercises.
            </p>
          )}
          {children}
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ShortcutsDialog open={help} onClose={() => setHelp(false)} />
    </div>
  )
}
