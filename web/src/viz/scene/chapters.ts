/** Chapter names and colours, and the story page keyboard hook. */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { StoryChapter } from '../../types/story.ts'

export const chapterMeta: Record<StoryChapter, { label: string; color: string }> = {
  setup: { label: 'Setup', color: 'var(--ink-3)' },
  problem: { label: 'Problem', color: 'var(--err)' },
  solution: { label: 'Solution', color: 'var(--ok)' },
  technique: { label: 'Technique', color: 'var(--e-var)' },
  tradeoff: { label: 'Trade-off', color: 'var(--warn)' },
  case: { label: 'Case', color: 'var(--e-ptr)' },
  insight: { label: 'Insight', color: 'var(--accent)' },
  recap: { label: 'Recap', color: 'var(--ink-2)' },
}

/**
 * Page keys for a story: ←/→ and k/j step, Space pauses packets, Home/End jump.
 * Ignored while typing, with modifiers, or when a dialog is open (same guard as Layout).
 */
export function useStoryKeys(h: { prev: () => void; next: () => void; first: () => void; last: () => void; togglePause: () => void }, enabled = true) {
  const ref = useRef(h)
  useLayoutEffect(() => { ref.current = h })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (document.querySelector('[role="dialog"]')) return
      const k = ref.current
      switch (e.key) {
        case 'ArrowRight': case 'j': e.preventDefault(); k.next(); break
        case 'ArrowLeft': case 'k': e.preventDefault(); k.prev(); break
        case 'Home': e.preventDefault(); k.first(); break
        case 'End': e.preventDefault(); k.last(); break
        case ' ':
          // a focused button or link keeps Space for itself
          if (/^(BUTTON|A|SUMMARY)$/.test(t.tagName)) return
          e.preventDefault(); k.togglePause(); break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
