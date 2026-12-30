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

/** Widgets that use arrow keys, Home/End or Space themselves; the page keys stay out of their way. */
const OWN_KEYS = '[role="tablist"],[role="radiogroup"],[role="listbox"],[role="menu"],[role="menubar"],[role="slider"],[role="spinbutton"],[role="grid"],[role="tree"],[role="textbox"],[role="combobox"],[data-own-keys]'

/**
 * Page keys for a story: ←/→ and k/j step, Space pauses packets, Home/End jump.
 * Ignored while typing (inputs, editors, IME composition), with modifiers, inside widgets that
 * use those keys themselves, or when a dialog is open (same guard as Layout). Handled keys are
 * marked with preventDefault, so Layout's global shortcuts never see them a second time.
 */
export function useStoryKeys(h: { prev: () => void; next: () => void; first: () => void; last: () => void; togglePause: () => void }, enabled = true) {
  const ref = useRef(h)
  useLayoutEffect(() => { ref.current = h })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.isComposing) return
      const t = e.target instanceof HTMLElement ? e.target : document.body
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || t.closest(OWN_KEYS)) return
      if (document.querySelector('[role="dialog"],[aria-modal="true"]')) return
      const k = ref.current
      switch (e.key) {
        case 'ArrowRight': case 'j': e.preventDefault(); k.next(); break
        case 'ArrowLeft': case 'k': e.preventDefault(); k.prev(); break
        case 'Home': e.preventDefault(); k.first(); break
        case 'End': e.preventDefault(); k.last(); break
        case ' ':
          // a focused control keeps Space for itself (buttons press, links and summaries open)
          if (/^(BUTTON|A|SUMMARY)$/.test(t.tagName) || t.closest('button,a,summary,[role="button"]')) return
          if (e.repeat) { e.preventDefault(); return }
          e.preventDefault(); k.togglePause(); break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}
