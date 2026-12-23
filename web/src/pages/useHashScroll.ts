import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/** Scrolls to the element named by the URL hash once `ready` (content rendered); returns the decoded hash. */
export function useHashScroll(ready = true) {
  const loc = useLocation()
  useEffect(() => {
    if (!ready) return
    const id = decodeURIComponent(loc.hash.slice(1))
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 50)
  }, [loc.hash, ready])
  return decodeURIComponent(loc.hash.slice(1))
}
