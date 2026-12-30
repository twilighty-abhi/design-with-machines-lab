/** A tiny static picture of a blueprint stage, loaded only when the card comes near the screen. */
import { useEffect, useRef, useState } from 'react'
import type { Scene } from '../../types/story.ts'
import { loadBlueprint } from '../../content/blueprints/load.ts'
import { SceneStage } from '../scene/SceneStage.tsx'

export function BlueprintThumb({ id, stage = 'last', className = '' }: { id: string; stage?: 'first' | 'last'; className?: string }) {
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
    loadBlueprint(id).then((b) => {
      if (!live || !b) return
      const st = stage === 'first' ? b.stages[0] : b.stages[b.stages.length - 1]
      setScene(st?.scene ?? null)
    }, () => {})
    return () => { live = false }
  }, [near, id, stage])
  return (
    <div ref={ref} aria-hidden className={'sc-thumb relative overflow-hidden ' + className}>
      {scene ? <SceneStage scene={scene} thumb className="absolute inset-0" /> : <div className="sc-stage absolute inset-0" />}
    </div>
  )
}
