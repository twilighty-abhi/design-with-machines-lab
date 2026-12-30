import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { search, useSearchCorpus, type Hit } from '../lib/search.ts'
import { completion, dueReviews, rankOf, recommendNext, streakOf, xpOf } from '../lib/stats.ts'
import { flatById, neighbors } from '../lib/course.ts'
import { INSTALL_URL, REPO_URL, STATIC_SITE } from '../lib/site.ts'
import { useDialog } from '../lib/useDialog.ts'
import { useScrollRestoration } from '../lib/useScrollRestoration.ts'
import { prefersReducedMotion } from '../lib/motion.ts'
import { Icon, type IconName } from './icons.tsx'
import { Kbd, ProgressBar } from './ui.tsx'
import { TEXT_SIZES, usePrefs } from './prefs.ts'
import { Logo } from './brand/Logo.tsx'
import { Footer } from './Footer.tsx'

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
const NAV_ITEMS = NAV.flatMap((g) => g.items)
const GO_KEYS: Record<string, string> = Object.fromEntries(NAV_ITEMS.filter((i) => i.keys).map((i) => [i.keys!.slice(2), i.to]))

/** Light or dark as actually shown: the saved choice, with "system" resolved against the OS. */
const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')
const subscribeOsTheme = (cb: () => void) => { const mq = darkQuery(); mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb) }
function useResolvedDark() {
  const theme = useProgress((s) => s.theme)
  const osDark = useSyncExternalStore(subscribeOsTheme, () => darkQuery().matches, () => false)
  return theme === 'dark' || (theme === 'system' && osDark)
}

function useThemeEffect(dark: boolean) {
  const reduce = useProgress((s) => s.reduceMotion)
  // Layout effect: the class flips before the browser paints the new state, and transitions are
  // held for that frame so every surface changes together instead of fading at its own pace.
  useLayoutEffect(() => {
    const de = document.documentElement
    if (de.classList.contains('dark') === dark) return
    de.classList.add('theme-switching')
    de.classList.toggle('dark', dark)
    void de.offsetWidth // apply the new colours with transitions still off
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => de.classList.remove('theme-switching')))
    return () => { cancelAnimationFrame(raf); de.classList.remove('theme-switching') }
  }, [dark])
  useLayoutEffect(() => { document.documentElement.classList.toggle('reduce-motion', reduce) }, [reduce])
}

const kindLabel: Record<Hit['kind'], string> = { challenge: 'Challenge', lab: 'Lab', lesson: 'Lesson', planned: 'Planned', module: 'Module', level: 'Level', project: 'Project', glossary: 'Term', reference: 'Reference', exercise: 'Exercise', story: 'Story', practice: 'Practice', blueprint: 'Blueprint', cheatsheet: 'Cheatsheet' }
const kindIcon: Record<Hit['kind'], IconName> = { challenge: 'pencil', lab: 'flask', lesson: 'book', planned: 'book', module: 'layers', level: 'map', project: 'build', glossary: 'text', reference: 'list', exercise: 'check', story: 'stories', practice: 'target', blueprint: 'blueprint', cheatsheet: 'sheet' }

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const ready = useSearchCorpus(open)
  useDialog(open, box, onClose, input)
  const hits = q.trim() ? search(q, 12) : []
  const active = Math.min(sel, Math.max(0, hits.length - 1))
  // keep the keyboard selection on screen inside the scrolling list
  useEffect(() => { list.current?.querySelector(`#palette-opt-${active}`)?.scrollIntoView({ block: 'nearest' }) }, [active, q])
  if (!open) return null
  const go = (h?: Hit) => { if (!h) { if (q.trim()) nav(`/search?q=${encodeURIComponent(q)}`); onClose(); return } nav(h.href); onClose() }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 pt-[8vh] sm:p-4 sm:pt-[12vh]" onMouseDown={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="Search" className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Icon name="search" size={17} className="text-ink-3" />
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setSel(0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel(hits.length ? (active + 1) % hits.length : 0) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(hits.length ? (active - 1 + hits.length) % hits.length : 0) }
              else if (e.key === 'Home' && hits.length && e.ctrlKey) { e.preventDefault(); setSel(0) }
              else if (e.key === 'End' && hits.length && e.ctrlKey) { e.preventDefault(); setSel(hits.length - 1) }
              else if (e.key === 'Enter') { e.preventDefault(); go(hits[active]) }
            }}
            placeholder="Search lessons, stories, terms, syntax…"
            role="combobox"
            aria-label="Search"
            aria-expanded={hits.length > 0}
            aria-controls="palette-results"
            aria-autocomplete="list"
            aria-activedescendant={hits.length ? `palette-opt-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent py-3.5 text-[0.9375rem] text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
          />
          <button type="button" onClick={onClose} className="shrink-0 rounded-md px-1.5 py-1 text-xs text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Close search"><Kbd>esc</Kbd></button>
        </div>
        <ul ref={list} id="palette-results" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
          {q.trim() && hits.length === 0 && <li role="presentation" className="px-4 py-6 text-center text-sm text-ink-3">{ready ? <>No results for “{q}”.</> : 'Searching…'}</li>}
          {!q.trim() && <li role="presentation" className="px-4 py-5 text-center text-sm text-ink-3">Type to search lessons, stories, practice, blueprints, cheatsheets, projects and terms.</li>}
          {hits.map((h, i) => (
            <li key={h.href + '|' + h.title} id={`palette-opt-${i}`} role="option" aria-selected={i === active}
              onMouseMove={() => { if (i !== active) setSel(i) }} onClick={() => go(h)}
              className={'flex cursor-pointer items-start gap-3 px-4 py-2 ' + (i === active ? 'bg-accent-soft/70' : '')}>
              <span className={'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ' + (i === active ? 'bg-surface text-accent-ink' : 'bg-surface-2 text-ink-3')}><Icon name={kindIcon[h.kind]} size={15} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 truncate text-sm font-medium text-ink">{h.title}</span>
                  <span className="ml-auto shrink-0 text-[0.6875rem] font-semibold uppercase tracking-wide text-ink-3">{kindLabel[h.kind]}</span>
                </span>
                <span className="block truncate text-xs text-ink-3">{h.subtitle}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-xs text-ink-3">
          <span className="hidden sm:inline">↑↓ navigate · ↵ open · esc close</span>
          {q.trim() ? <button type="button" className="ml-auto font-medium text-accent-ink hover:underline" onClick={() => go()}>All results →</button> : <span />}
        </div>
      </div>
    </div>
  )
}

const SHORTCUTS: [keys: string[], what: string][] = [
  [['/'], 'Search everything'],
  [['Ctrl', 'K'], 'Search everything (also ⌘ K)'],
  [[']'], 'Next lesson (on a lesson page)'],
  [['['], 'Previous lesson (on a lesson page)'],
  [['f'], 'Focus mode: hide the side menu'],
  [['+'], 'Larger text'],
  [['-'], 'Smaller text'],
  // every "g then a letter" jump, straight from the side menu so the list never falls behind it
  ...NAV_ITEMS.filter((i) => i.keys).map((i): [string[], string] => [i.keys!.split(' '), `Go to ${i.label}`]),
  [['?'], 'Show this list'],
]

function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  useDialog(open, box, onClose, close)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 pt-[6vh] sm:p-4 sm:pt-[10vh]" onMouseDown={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="shortcuts-h" className="flex max-h-[86vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="shortcuts-h" className="font-semibold text-ink">Keyboard shortcuts</h2>
          <button ref={close} type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"><Icon name="close" /></button>
        </div>
        <dl className="min-h-0 flex-1 divide-y divide-line/70 overflow-y-auto overscroll-contain px-5 py-1 text-sm">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={what} className="flex items-center justify-between gap-4 py-2">
              <dt className="text-ink-2">{what}</dt>
              <dd className="flex shrink-0 items-center gap-1">{keys.map((k, i) => <Kbd key={i}>{k}</Kbd>)}</dd>
            </div>
          ))}
        </dl>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-3">Press <Kbd>g</Kbd> then the letter within a second. Inside a visualization: ← → step, Space play or pause, Home reset.</p>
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
      setP(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0)
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    // the lesson body arrives after the route (and grows as visuals load): re-measure on growth
    const ro = new ResizeObserver(on)
    ro.observe(document.body)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); ro.disconnect(); if (raf) cancelAnimationFrame(raf) }
  }, [enabled, key])
  return p
}

const iconBtn = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink'
/** Short screens (≤ 960px tall) get a tighter menu so most of it fits without scrolling. */
const navItem = 'relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm [@media(max-height:960px)]:py-[0.3125rem]'

/** The side menu: Continue card, grouped links, then Settings and Shortcuts pinned at the bottom. */
function SideNav({ onHelp, scrollActive }: { onHelp: () => void; scrollActive: boolean }) {
  const s = useProgress()
  const due = dueReviews(s).length
  const next = recommendNext(s)
  const all = completion(s)
  const nextLevel = next && all.byLevel.find((l) => l.level.id === next.level.id)
  const started = Object.keys(s.lessons).length > 0
  const scroller = useRef<HTMLDivElement>(null)
  const loc = useLocation()
  // Bring the current page's link into view when the menu is taller than the screen.
  useEffect(() => {
    if (!scrollActive) return
    const el = scroller.current?.querySelector<HTMLElement>('[aria-current="page"]')
    const box = scroller.current
    if (!el || !box) return
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect()
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2
  }, [loc.pathname, scrollActive])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 py-4 [@media(max-height:960px)]:space-y-4 [@media(max-height:960px)]:py-3">
        {next && (
          <Link to={`/lesson/${next.meta.id}`} className="group block rounded-xl border border-accent/30 bg-accent-soft/50 p-3 hover:border-accent">
            <p className="flex items-center justify-between text-[0.6875rem] font-semibold uppercase tracking-[0.07em] text-accent-ink">
              {started ? 'Continue' : 'Start here'}
              <Icon name="arrowRight" size={14} className="transition-transform group-hover:translate-x-0.5" />
            </p>
            <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-ink [@media(max-height:960px)]:line-clamp-1">{next.meta.title}</p>
            <p className="mt-0.5 truncate text-xs text-ink-3 [@media(max-height:960px)]:hidden">{next.level.id.toUpperCase()} · {next.module.title}</p>
            {nextLevel && nextLevel.total > 0 && (
              <div className="mt-2 flex items-center gap-2">
                <ProgressBar value={nextLevel.done / nextLevel.total} label={`${next.level.id.toUpperCase()} progress`} className="flex-1" />
                <span className="text-[0.6875rem] tabular-nums text-ink-3">{nextLevel.done}/{nextLevel.total}</span>
              </div>
            )}
          </Link>
        )}
        <nav aria-label="Main" className="space-y-4 [@media(max-height:960px)]:space-y-3">
          {NAV.map((g) => (
            <div key={g.group}>
              <p className="mb-1 px-3 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ink-3">{g.group}</p>
              <ul className="space-y-0.5">
                {g.items.map((n) => (
                  <li key={n.to}>
                    <NavLink to={n.to} end={n.end} className={({ isActive }) => navItem + ' ' + (isActive ? 'bg-surface font-semibold text-ink shadow-card before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-accent' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}>
                      {({ isActive }) => (
                        <>
                          <Icon name={n.icon} size={17} className={isActive ? 'text-accent-ink' : 'text-ink-3'} />
                          <span className="min-w-0 truncate">{n.label}</span>
                          {n.to === '/review' && due > 0 && <span className="ml-auto rounded-full bg-accent px-1.5 py-px text-[0.6875rem] font-semibold text-on-accent" title={`${due} lesson${due === 1 ? '' : 's'} due for review`}>{due}<span className="sr-only"> due</span></span>}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      {/* pinned under the scrolling list, side by side so the list keeps the height */}
      <div className="grid shrink-0 grid-cols-2 gap-1 border-t border-line px-3 py-2">
        <NavLink to="/settings" className={({ isActive }) => navItem + ' gap-2 px-2.5 ' + (isActive ? 'bg-surface font-semibold text-ink shadow-card' : 'text-ink-2 hover:bg-surface-2/70 hover:text-ink')}>
          <Icon name="gear" size={17} className="text-ink-3" />Settings
        </NavLink>
        <button type="button" onClick={onHelp} title="Keyboard shortcuts (?)" className={navItem + ' gap-2 px-2.5 text-left text-ink-2 hover:bg-surface-2/70 hover:text-ink'}>
          <Icon name="keyboard" size={17} className="text-ink-3" />Shortcuts
        </button>
      </div>
    </div>
  )
}

/** Shown while a page's code loads (first visit only: later navigations keep the old page up). */
export function PageFallback() {
  return (
    <div className="route-fallback mx-auto max-w-5xl space-y-5" aria-busy="true" aria-label="Loading page">
      <div className="space-y-2.5">
        <div className="h-3 w-24 animate-pulse rounded bg-surface-2" />
        <div className="h-8 w-2/3 max-w-md animate-pulse rounded-lg bg-surface-2" />
        <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-surface-2" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-36 animate-pulse rounded-xl bg-surface-2" />)}
      </div>
      <div className="h-64 animate-pulse rounded-xl bg-surface-2" />
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const dark = useResolvedDark()
  useThemeEffect(dark)
  useScrollRestoration()
  const [palette, setPalette] = useState(false)
  const [menu, setMenu] = useState(false)
  const [help, setHelp] = useState(false)
  const loc = useLocation()
  const navigate = useNavigate()
  const s = useProgress()
  const rank = rankOf(xpOf(s))
  const streak = streakOf(s)
  const due = dueReviews(s).length
  const setTheme = useProgress((x) => x.setTheme)
  const { textSize, focus, setFocus, stepTextSize } = usePrefs()
  const drawer = useRef<HTMLDivElement>(null)
  const drawerClose = useRef<HTMLButtonElement>(null)
  const closeMenu = useCallback(() => setMenu(false), [])
  useDialog(menu, drawer, closeMenu, drawerClose)

  const lessonId = /^\/lesson\/([^/]+)/.exec(loc.pathname)?.[1]
  const onLesson = !!lessonId && !!flatById[lessonId]
  const read = useReadProgress(onLesson, loc.pathname)

  useLayoutEffect(() => { document.documentElement.dataset.text = textSize }, [textSize])
  useLayoutEffect(() => { document.documentElement.classList.toggle('focus-mode', focus) }, [focus])
  // A new page fades in briefly. Done with the Web Animations API on <main> rather than a keyed
  // wrapper: remounting the route tree would reset its Suspense boundary and flash the fallback.
  // Opacity only, so fixed-position children are never re-parented by a transform.
  const mainRef = useRef<HTMLElement>(null)
  const firstPath = useRef(true)
  useLayoutEffect(() => {
    if (firstPath.current) { firstPath.current = false; return }
    if (prefersReducedMotion()) return
    const a = mainRef.current?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
    return () => a?.cancel()
  }, [loc.pathname])
  // the drawer closes on any navigation, including Back
  useEffect(() => { setMenu(false) }, [loc.pathname, loc.search])
  // a drawer left open while widening to desktop would keep the page locked behind it
  useEffect(() => {
    if (!menu) return
    const mq = window.matchMedia('(min-width: 64rem)')
    const on = () => { if (mq.matches) setMenu(false) }
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [menu])

  const pendingG = useRef(0)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) { e.preventDefault(); setMenu(false); setHelp(false); setPalette(true); return }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.repeat) return
      if (document.querySelector('[role="dialog"]')) return
      // Single-key shortcuts belong to the page only when focus is on the page itself, a link or a
      // plain button. Diagrams and other focusable widgets (the architecture lab uses f, + and -) keep their keys.
      const plain = t === document.body || t === document.documentElement || (/^(A|BUTTON|SUMMARY|MAIN)$/.test(t.tagName) && !t.closest('svg'))
      if (!plain) return
      const wasG = Date.now() - pendingG.current < 1000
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

  const sizeIdx = TEXT_SIZES.indexOf(textSize)
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-ink focus:shadow-pop">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-3 sm:px-4">
          <button type="button" className={iconBtn + ' lg:hidden'} aria-label="Open menu" aria-haspopup="dialog" aria-expanded={menu} aria-controls="nav-drawer" onClick={() => setMenu(true)}><Icon name="menu" size={20} /></button>
          <Link to="/" aria-label="Design with Machines Lab: home" className="flex shrink-0 items-center gap-2 rounded-lg font-semibold tracking-tight text-ink lg:w-[13.5rem]">
            {/* full wordmark where the header has room for it; "DwM Lab" from 360px; the mark alone below */}
            <Logo size={32} wordmarkClassName="hidden text-sm lg:inline" />
            <span aria-hidden className="hidden whitespace-nowrap text-sm tracking-[-0.02em] min-[360px]:inline lg:hidden">DwM <span className="text-accent-ink">Lab</span></span>
          </Link>
          <button type="button" onClick={() => setPalette(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-left text-sm text-ink-3 shadow-card hover:border-ink-3/40 sm:max-w-md" aria-label="Search (/ or Ctrl+K)" aria-haspopup="dialog">
            <Icon name="search" size={16} />
            <span className="truncate"><span className="sm:hidden">Search</span><span className="hidden sm:inline">Search lessons, terms, syntax…</span></span>
            <span className="ml-auto hidden md:inline"><Kbd>/</Kbd></span>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1 text-[0.8125rem] text-ink-2">
            {due > 0 && (
              <Link to="/review" className="mr-1 hidden items-center gap-1.5 whitespace-nowrap rounded-full bg-accent-soft px-2.5 py-1 font-medium text-accent-ink hover:bg-accent-soft/70 xl:flex">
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
              <button type="button" onClick={() => stepTextSize(-1)} disabled={sizeIdx === 0} aria-label="Smaller text" title="Smaller text (-)" className="h-8 w-8 rounded-l-lg text-xs font-semibold hover:bg-surface-2 disabled:opacity-35 disabled:hover:bg-transparent">A</button>
              <span aria-hidden className="h-4 w-px bg-line" />
              <button type="button" onClick={() => stepTextSize(1)} disabled={sizeIdx === TEXT_SIZES.length - 1} aria-label="Larger text" title="Larger text (+)" className="h-8 w-8 rounded-r-lg text-base font-semibold hover:bg-surface-2 disabled:opacity-35 disabled:hover:bg-transparent">A</button>
            </div>
            <button type="button" onClick={() => setFocus(!focus)} aria-pressed={focus} title="Focus mode (f)" aria-label="Focus mode" className={iconBtn + ' max-lg:hidden ' + (focus ? 'bg-accent-soft text-accent-ink' : '')}><Icon name="focus" /></button>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className={iconBtn} aria-label="Source code on GitHub (opens in a new tab)" title="Source code on GitHub"><Icon name="github" /></a>
            <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} className={iconBtn} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}><Icon name={dark ? 'sun' : 'moon'} /></button>
          </div>
        </div>
        {onLesson && (
          <div className="pointer-events-none absolute inset-x-0 -bottom-px h-[3px]" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(read * 100)}>
            <div className="h-full origin-left bg-accent will-change-transform" style={{ transform: `scaleX(${read})` }} />
          </div>
        )}
      </header>
      <div className="mx-auto flex max-w-[1400px]">
        <aside data-chrome="sidebar" aria-label="Side menu" className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-60 shrink-0 border-r border-line lg:block">
          <SideNav onHelp={() => setHelp(true)} scrollActive />
        </aside>
        {/* Mobile drawer: always mounted (hidden when closed) so it can slide in and out. */}
        <div className={'fixed inset-0 z-40 lg:hidden ' + (menu ? 'visible' : 'invisible')} aria-hidden={!menu}>
          <div className={'absolute inset-0 bg-black/40 transition-opacity duration-200 ' + (menu ? 'opacity-100' : 'opacity-0')} onClick={closeMenu} />
          <div
            ref={drawer}
            id="nav-drawer"
            // a dialog only while open: shortcuts and other code treat any [role=dialog] as "a modal is up"
            role={menu ? 'dialog' : undefined}
            aria-modal={menu ? true : undefined}
            aria-label="Menu"
            className={'absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-bg shadow-pop transition-transform duration-200 ease-out will-change-transform ' + (menu ? 'translate-x-0' : '-translate-x-full')}
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-3">
              <Link to="/" className="flex items-center gap-2 rounded-lg text-ink"><Logo size={30} wordmarkClassName="text-sm" /></Link>
              <button ref={drawerClose} type="button" onClick={closeMenu} className={iconBtn} aria-label="Close menu"><Icon name="close" size={20} /></button>
            </div>
            <div className="min-h-0 flex-1"><SideNav onHelp={() => { setMenu(false); setHelp(true) }} scrollActive={menu} /></div>
          </div>
        </div>
        <main ref={mainRef} id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 outline-none sm:px-8 lg:py-8">
          {STATIC_SITE && (
            <p className="mb-6 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
              You're on the web version: lessons, labs and quizzes work, but Go code doesn't run here. <a href={INSTALL_URL} target="_blank" rel="noreferrer" className="font-medium text-accent-ink hover:underline">Install Design with Machines Lab ↗</a> to run code and check exercises.
            </p>
          )}
          {children}
          <Footer />
        </main>
      </div>
      {/* mounted only while open, so each opening starts with an empty query */}
      {palette && <CommandPalette open onClose={() => setPalette(false)} />}
      <ShortcutsDialog open={help} onClose={() => setHelp(false)} />
    </div>
  )
}
