/**
 * Motion preferences for code that animates from JavaScript (smooth scrolling, rAF tweens).
 * CSS transitions already collapse through the reduced-motion rules in index.css, but a
 * `behavior: 'smooth'` passed to scrollTo / scrollIntoView ignores CSS, so callers ask here.
 */
export function prefersReducedMotion(): boolean {
  if (typeof document === 'undefined') return false
  if (document.documentElement.classList.contains('reduce-motion')) return true
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** 'smooth' unless the learner asked for less motion (OS setting or the in-app toggle). */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth')
