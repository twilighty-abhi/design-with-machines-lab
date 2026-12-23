/**
 * Glossary access for the app.
 *  - Which lessons teach a term is derived from each lesson's `glossary` field (copied into the
 *    generated lesson index). That field is the single source: glossary terms carry no lesson list.
 *  - The glossary itself (~300 KB of definitions) loads lazily, the first time a page needs it.
 */
import { useEffect, useState } from 'react'
import { flatLessons } from './course.ts'
import type { GlossaryTerm } from '../types/content.ts'

let lessonsByTerm: Map<string, string[]> | undefined
/** Ids of the written lessons that list `termId` in their `glossary`, in course order. */
export function lessonsForTerm(termId: string): string[] {
  if (!lessonsByTerm) {
    lessonsByTerm = new Map()
    for (const f of flatLessons) for (const t of f.summary?.glossary ?? []) {
      const ids = lessonsByTerm.get(t)
      if (ids) ids.push(f.meta.id)
      else lessonsByTerm.set(t, [f.meta.id])
    }
  }
  return lessonsByTerm.get(termId) ?? []
}

let terms: GlossaryTerm[] | undefined
let loading: Promise<GlossaryTerm[]> | undefined
export function loadGlossary(): Promise<GlossaryTerm[]> {
  loading ??= import('../content/glossary-all.ts').then(
    (m) => (terms = m.glossary),
    (e: unknown) => { loading = undefined; throw e },
  )
  return loading
}

/** The glossary, or undefined while it loads (or if loading failed; `error` says so). */
export function useGlossary(): { terms?: GlossaryTerm[]; error?: string } {
  const [state, setState] = useState<{ terms?: GlossaryTerm[]; error?: string }>(() => ({ terms }))
  useEffect(() => {
    if (terms) return
    let live = true
    loadGlossary().then(
      (t) => live && setState({ terms: t }),
      (e: unknown) => live && setState({ error: e instanceof Error ? e.message : String(e) }),
    )
    return () => { live = false }
  }, [])
  return state
}
