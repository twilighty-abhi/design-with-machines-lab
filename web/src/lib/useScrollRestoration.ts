import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/**
 * Browser-like scroll handling for the SPA (BrowserRouter has no <ScrollRestoration>):
 * - a new page (link, shortcut, search result) starts at the top;
 * - Back and Forward (and a reload) return to where the reader was on that entry;
 * - a hash in the URL is left to the page, which scrolls to its target once rendered;
 * - changing only the hash, or replacing the URL (filters, search-as-you-type), never jumps.
 *
 * Pages load lazily and lessons fetch their body, so a restored position may not exist yet
 * when the route commits. The restore retries each frame until the page is tall enough,
 * and gives up after a while or as soon as the reader scrolls on their own.
 */
const STORE = 'dwm-lab:scroll'
const read = (): Record<string, number> => { try { return JSON.parse(sessionStorage.getItem(STORE) ?? '{}') } catch { return {} } }
/**
 * The history entry being shown, read from the browser rather than React state so a scroll
 * that lands mid-navigation is filed under the right entry. Entries made by plain #anchor
 * clicks carry no router key, so those are keyed by URL.
 */
const entryKey = () => {
  const k = (history.state as { key?: string } | null)?.key
  return k && k !== 'default' ? k : location.pathname + location.search + location.hash
}

export function useScrollRestoration() {
  const loc = useLocation()
  const navType = useNavigationType()
  const positions = useRef<Record<string, number>>(read())
  const prevPath = useRef<string | null>(null)

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    let raf = 0
    const save = () => {
      raf = 0
      positions.current[entryKey()] = Math.round(window.scrollY)
      try { sessionStorage.setItem(STORE, JSON.stringify(positions.current)) } catch { /* private mode: keep in memory */ }
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(save) }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', save)
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', save); cancelAnimationFrame(raf) }
  }, [])

  useLayoutEffect(() => {
    const pathChanged = prevPath.current !== null && prevPath.current !== loc.pathname
    prevPath.current = loc.pathname
    const saved = positions.current[entryKey()]
    if (navType === 'POP' && saved !== undefined) return restore(saved)
    if (navType === 'PUSH' && pathChanged) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    // REPLACE, hash-only changes, and query changes on the same page keep the position.
    return undefined
  }, [loc.key, loc.pathname, loc.search, loc.hash, navType])
}

function restore(y: number) {
  let raf = 0
  let settledAt = 0
  const start = performance.now()
  const stop = () => { cancelAnimationFrame(raf); raf = 0; for (const e of USER) window.removeEventListener(e, stop) }
  // The reader taking over (wheel, touch, keys, a click) ends the restore at once.
  const USER = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
  for (const e of USER) window.addEventListener(e, stop, { passive: true })
  const tick = (now: number) => {
    window.scrollTo({ top: y, left: 0, behavior: 'instant' })
    const reached = Math.abs(window.scrollY - y) < 2
    // Keep holding the position briefly after reaching it: a page's own hash scroll or a late
    // image can still move it in the first frames after mounting.
    if (reached && !settledAt) settledAt = now
    if ((settledAt && now - settledAt > 350) || now - start > 2500) return stop()
    raf = requestAnimationFrame(tick)
  }
  tick(start)
  return stop
}
