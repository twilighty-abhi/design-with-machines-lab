import { useEffect, useState } from 'react'
import { loadLesson } from '../content/loadLesson.ts'
import type { Lesson } from '../types/content.ts'

/**
 * The full lesson body for `id`, loaded on demand. Returns undefined while
 * loading (or when id is undefined); `error` is set if the chunk failed to load.
 */
export function useLesson(id: string | undefined): Lesson | undefined {
  return useLessonState(id).lesson
}

export function useLessonState(id: string | undefined): { lesson?: Lesson; loading: boolean; error?: string; retry: () => void } {
  const [state, setState] = useState<{ id?: string; lesson?: Lesson; error?: string }>({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!id) return
    let live = true
    loadLesson(id).then(
      (lesson) => live && setState({ id, lesson, error: lesson ? undefined : 'not found' }),
      (e: unknown) => live && setState({ id, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => { live = false }
  }, [id, attempt])
  const current = state.id === id ? state : {}
  return { lesson: current.lesson, error: current.error, loading: !!id && !current.lesson && !current.error, retry: () => setAttempt((n) => n + 1) }
}
