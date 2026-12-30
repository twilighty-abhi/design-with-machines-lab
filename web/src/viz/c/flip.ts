/**
 * FLIP for HTML visuals: elements marked `data-flip="<stable key>"` inside a root glide from
 * where they were at the previous step to where they are now (Web Animations API: no React
 * re-render per frame). An element whose key is new pops in; with `data-flip-from="start"`
 * it slides in from the root's left edge instead (a value arriving from a sender).
 * Reduced motion (OS or in-app setting): nothing animates.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useReducedMotion } from '../kit.tsx'

const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)'
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'

interface Box { x: number; y: number }

function rel(el: HTMLElement, root: HTMLElement, rb: DOMRect): Box {
  const r = el.getBoundingClientRect()
  return { x: r.left - rb.left + root.scrollLeft, y: r.top - rb.top + root.scrollTop }
}

/**
 * Run FLIP inside `root` whenever `dep` changes (`duration` in ms). The first run only records
 * positions, so nothing animates on the initial paint.
 */
export function useFlip(root: RefObject<HTMLElement | null>, dep: unknown, { duration = 420, pop = true }: { duration?: number; pop?: boolean } = {}) {
  const reduced = useReducedMotion()
  const last = useRef<Map<string, Box> | null>(null)
  useLayoutEffect(() => {
    const host = root.current
    if (!host) return
    const rb = host.getBoundingClientRect()
    const els = host.querySelectorAll<HTMLElement>('[data-flip]')
    const prev = last.current
    const next = new Map<string, Box>()
    const jobs: (() => void)[] = []
    els.forEach((el) => {
      const key = el.dataset.flip!
      const running = el.getAnimations().filter((a) => (a as Animation & { id: string }).id === 'flip')
      // Where it is drawn right now (mid-animation included), then where it really is.
      const visual = running.length ? rel(el, host, rb) : null
      running.forEach((a) => a.cancel())
      const now = rel(el, host, rb)
      next.set(key, now)
      if (!prev || reduced || typeof el.animate !== 'function') return
      const from = visual ?? prev.get(key)
      if (from) {
        const dx = from.x - now.x, dy = from.y - now.y
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
        jobs.push(() => {
          const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration, easing: EASE })
          a.id = 'flip'
        })
      } else if (pop) {
        const fromStart = el.dataset.flipFrom === 'start'
        const dx = fromStart ? -Math.max(24, now.x) : 0
        jobs.push(() => {
          const a = fromStart
            ? el.animate([{ transform: `translate(${dx}px, 0)`, opacity: 0.2 }, { transform: 'translate(0, 0)', opacity: 1 }], { duration: duration + 80, easing: EASE })
            : el.animate([{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, easing: EASE_OUT })
          a.id = 'flip'
        })
      }
    })
    last.current = next
    jobs.forEach((j) => j())
  }, [dep, reduced]) // eslint-disable-line react-hooks/exhaustive-deps
}
