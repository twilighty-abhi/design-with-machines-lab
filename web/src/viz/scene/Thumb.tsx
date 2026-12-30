/** A tiny static picture of a story's first scene, loaded only when the card comes near the screen. */
import { useEffect, useRef, useState } from 'react'
import type { Scene } from '../../types/story.ts'
import { loadStory } from '../../content/stories/load.ts'
import { SceneStage } from './SceneStage.tsx'

export function StoryThumb({ id, className = '' }: { id: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [scene, setScene] = useState<Scene | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect() } }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let live = true
    loadStory(id).then((s) => { if (live && s) setScene(s.steps[0]?.scene ?? null) }, () => {})
    return () => { live = false }
  }, [near, id])
  return (
    <div ref={ref} aria-hidden className={'sc-thumb relative overflow-hidden ' + className}>
      {scene ? <SceneStage scene={scene} thumb className="absolute inset-0" /> : <div className="sc-stage absolute inset-0" />}
    </div>
  )
}
