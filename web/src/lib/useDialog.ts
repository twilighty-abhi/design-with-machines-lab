import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

let locks = 0
let saved: { overflow: string; paddingRight: string } | undefined
/** Stops the page behind a dialog from scrolling, without the layout jumping when the scrollbar goes. */
function lockScroll() {
  if (locks++ > 0) return
  const de = document.documentElement
  // index.css reserves the gutter (scrollbar-gutter: stable); only pad when a browser ignores it
  const stable = getComputedStyle(de).scrollbarGutter?.includes('stable')
  const gap = window.innerWidth - de.clientWidth
  saved = { overflow: de.style.overflow, paddingRight: de.style.paddingRight }
  de.style.overflow = 'hidden'
  if (gap > 0 && !stable) de.style.paddingRight = `${gap}px`
}
function unlockScroll() {
  if (--locks > 0 || !saved) return
  const de = document.documentElement
  de.style.overflow = saved.overflow
  de.style.paddingRight = saved.paddingRight
  saved = undefined
}

/**
 * Modal behaviour for a dialog or drawer while `open`: Tab and Shift+Tab stay inside `ref`,
 * Escape calls `onClose`, the page behind does not scroll, and focus goes back to whatever
 * had it before the dialog opened. `initial` (or the first focusable element) gets focus.
 */
export function useDialog(open: boolean, ref: RefObject<HTMLElement | null>, onClose: () => void, initial?: RefObject<HTMLElement | null>) {
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const node = ref.current
    lockScroll()
    const focusFirst = () => {
      const el = initial?.current ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE)
      el?.focus({ preventScroll: true })
    }
    // after paint, so a dialog that just mounted (or just became visible) can take focus
    const raf = requestAnimationFrame(focusFirst)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return }
      if (e.key !== 'Tab' || !ref.current) return
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (!items.length) { e.preventDefault(); return }
      const first = items[0], last = items[items.length - 1]
      const inside = ref.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      unlockScroll()
      // only hand focus back if it is still inside the dialog (or lost to <body>)
      const a = document.activeElement
      if (opener && document.contains(opener) && (!a || a === document.body || node?.contains(a))) opener.focus({ preventScroll: true })
    }
  }, [open, ref, initial])
}
