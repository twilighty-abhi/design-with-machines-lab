/**
 * `scene` visualization: a story's animated scene embedded in a lesson, with a compact step
 * player. Keys work while the frame has focus (←/→ step, Space pause, Home first step).
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Story } from '../../types/story.ts'
import type { SceneVizProps } from '../../types/viz.ts'
import { loadStory } from '../../content/stories/load.ts'
import { Inline } from '../../components/Markdown.tsx'
import { VizFrame, useReducedMotion } from '../kit.tsx'
import { SceneStage } from './SceneStage.tsx'
import { MetricStrip, PacketLegend, PlayerControls, StepRail } from './Player.tsx'
import { chapterMeta } from './chapters.ts'

export default function SceneViz({ storyId, steps }: SceneVizProps) {
  const [story, setStory] = useState<Story | null | undefined>(undefined)
  const [pos, setPos] = useState(0)
  const [paused, setPaused] = useState(false)
  const [speed, setSpeed] = useState(1)
  const reduced = useReducedMotion()
  useEffect(() => {
    let live = true
    loadStory(storyId).then((s) => { if (live) setStory(s ?? null) }, () => { if (live) setStory(null) })
    return () => { live = false }
  }, [storyId])

  if (story === undefined) return <div className="h-72 animate-pulse rounded-xl border border-line bg-surface-2" aria-label="Loading scene" />
  if (story === null) return <p className="text-sm text-ink-3">Story “{storyId}” is not available yet.</p>

  const order = (steps?.length ? steps : story.steps.map((_, i) => i)).filter((i) => i >= 0 && i < story.steps.length)
  const at = Math.min(pos, order.length - 1)
  const step = story.steps[order[at]]
  const prev = at > 0 ? story.steps[order[at - 1]] : undefined
  const go = (i: number) => setPos(Math.max(0, Math.min(order.length - 1, i)))
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'BUTTON' && e.key === ' ') return
    if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1) }
    else if (e.key === 'Home') { e.preventDefault(); go(0) }
    else if (e.key === ' ') { e.preventDefault(); setPaused((p) => !p) }
  }
  const ch = chapterMeta[step.chapter]

  return (
    <VizFrame title={story.title} fidelity="model" fidelityNote={story.modelNote} footer={<Link to={`/stories/${story.id}`} className="text-accent-ink hover:underline">Open the full story →</Link>}>
      <div tabIndex={0} onKeyDown={onKey} className="space-y-2.5 rounded-lg outline-offset-4" aria-label={`${story.title}: scene player`}>
        {order.length > 1 && <StepRail steps={order.map((i) => story.steps[i])} index={at} onPick={go} compact />}
        <MetricStrip metrics={story.metrics} values={step.metrics} prev={prev?.metrics} reduced={reduced} />
        <div className="overflow-hidden rounded-xl border border-line">
          <SceneStage scene={step.scene} paused={paused} speed={speed} label={step.title} className="aspect-[4/3] max-h-[440px] min-h-[240px] w-full sm:aspect-[16/10]" />
        </div>
        <p className="text-sm text-ink-2">
          <span className="mr-1.5 text-xs font-semibold uppercase tracking-[0.07em]" style={{ color: ch.color }}>{ch.label}</span>
          <span className="font-semibold text-ink">{step.title}.</span>{' '}
          <Inline text={step.body[0] ?? ''} />
        </p>
        <PlayerControls index={at} count={order.length} onPrev={() => go(at - 1)} onNext={() => go(at + 1)} paused={paused} onTogglePause={() => setPaused((p) => !p)} speed={speed} onSpeed={setSpeed} reduced={reduced} />
        <PacketLegend legend={story.legend} />
      </div>
    </VizFrame>
  )
}
