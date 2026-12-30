/**
 * Layout for scene-based practice (incident, spot): gauges + isometric scene on the left,
 * the reading / deciding panel on the right (stacked on small screens).
 */
import type { ReactNode, Ref } from 'react'
import type { Gauge, GaugeValues, PracticeItem } from '../../types/practice.ts'
import type { Scene } from '../../types/story.ts'
import type { EntityMark } from '../scene/engine.ts'
import { SceneStage } from '../scene/SceneStage.tsx'
import { PacketLegend } from '../scene/Player.tsx'
import { GaugeStrip } from './Gauges.tsx'

export function PracticeStage({ item, gauges, values, reserve, scene, label, reduced, hits, onHit, marks, overlay, under, stageRef, children }: {
  item: PracticeItem
  gauges: Gauge[]
  values: GaugeValues
  /** Every value set the item can show, so the gauge strip keeps one height. */
  reserve?: GaugeValues[]
  scene: Scene
  label: string
  reduced: boolean
  hits?: string[]
  onHit?: (id: string) => void
  marks?: Record<string, EntityMark>
  /** Small status line drawn over the scene's top-left corner. */
  overlay?: ReactNode
  /** Shown under the scene on small screens only (where the panel is far below). */
  under?: ReactNode
  stageRef?: Ref<HTMLDivElement>
  children: ReactNode
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)] lg:items-start">
      {/*
        On wide screens the stage sticks beside the panel. It is a flex column capped at the
        viewport height and the scene takes what is left, so the gauges and the legend stay on
        screen at any text size (a sticky box taller than the screen hides its ends).
      */}
      <div ref={stageRef} className="min-w-0 scroll-mt-2 space-y-3 lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6rem)] lg:flex-col">
        <div className="shrink-0"><GaugeStrip gauges={gauges} values={values} reserve={reserve} reduced={reduced} /></div>
        <div className="relative aspect-[4/3] max-h-[68vh] min-h-[260px] w-full overflow-hidden rounded-xl border border-line sm:aspect-[16/10] lg:max-h-none lg:min-h-[240px] lg:shrink">
          <SceneStage scene={scene} label={label} hits={hits} onHit={onHit} marks={marks} fitPad={overlay ? { top: 44 } : undefined} className="absolute inset-0" />
          {overlay && <div className="pointer-events-none absolute left-2.5 top-2.5 max-w-[80%]">{overlay}</div>}
        </div>
        {under && <div className="shrink-0 lg:hidden">{under}</div>}
        <div className="shrink-0"><PacketLegend legend={item.legend ?? ['req', 'res']} /></div>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** After a pick: on wide screens bring the outcome into view; on narrow ones the scene, so the change is seen. */
export function revealAfterPick(stage: HTMLElement | null, outcome: HTMLElement | null, reduced: boolean) {
  requestAnimationFrame(() => {
    const wide = window.matchMedia('(min-width: 1024px)').matches
    const behavior = reduced ? 'auto' : 'smooth'
    if (wide) outcome?.scrollIntoView({ block: 'nearest', behavior })
    else stage?.scrollIntoView({ block: 'start', behavior })
  })
}
