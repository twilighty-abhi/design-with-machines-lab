/**
 * React shell around SceneEngine: owns one <svg>, forwards scene / speed / pause / reduced
 * motion to the engine, and tells it when it is off-screen or the tab is hidden so the
 * animation loop sleeps. React never re-renders per frame.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { Scene } from '../../types/story.ts'
import { useReducedMotion } from '../kit.tsx'
import { SceneEngine, describeScene, type EntityMark } from './engine.ts'
import './scene.css'

const NO_HITS: string[] = []
const NO_MARKS: Record<string, EntityMark> = {}
type FitPad = { top?: number; right?: number; bottom?: number; left?: number }

export function SceneStage({ scene, paused = false, speed = 1, className = '', label, thumb = false, hits = NO_HITS, onHit, marks = NO_MARKS, fitPad }: {
  scene: Scene
  paused?: boolean
  speed?: number
  className?: string
  /** Accessible name prefix, e.g. the step title. */
  label?: string
  thumb?: boolean
  /** Entity ids that can be clicked (practice). Offer the same choices as buttons for keyboard users. */
  hits?: string[]
  onHit?: (id: string) => void
  /** Right / wrong / focus markers on entities. */
  marks?: Record<string, EntityMark>
  /** Stage edges (CSS px) the camera keeps clear of the scene, e.g. `{ top: 44 }` under an overlay pill. */
  fitPad?: FitPad
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const engine = useRef<SceneEngine | null>(null)
  const reduced = useReducedMotion()
  const onHitRef = useRef(onHit)
  // the latest props, read when an engine is (re)created so it starts in the right state
  const live = useRef({ paused, speed, reduced, fitPad })
  useLayoutEffect(() => {
    onHitRef.current = onHit
    live.current = { paused, speed, reduced, fitPad }
  })

  useLayoutEffect(() => {
    const el = svg.current
    const host = wrap.current
    if (!el || !host) return
    const eng = new SceneEngine(el, { thumb, reduced: live.current.reduced })
    engine.current = eng
    eng.setPaused(live.current.paused)
    eng.setSpeed(live.current.speed)
    if (live.current.fitPad) eng.setFitPad(live.current.fitPad)
    const r = host.getBoundingClientRect()
    eng.resize(r.width, r.height)
    let onScreen = true
    const sync = () => eng.setVisible(onScreen && document.visibilityState === 'visible')
    const io = new IntersectionObserver((es) => { onScreen = es[es.length - 1]?.isIntersecting ?? onScreen; sync() }, { rootMargin: '80px' })
    io.observe(host)
    const ro = new ResizeObserver((es) => {
      const b = es[es.length - 1]?.contentRect
      if (b) eng.resize(b.width, b.height)
    })
    ro.observe(host)
    document.addEventListener('visibilitychange', sync)
    return () => {
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', sync)
      eng.destroy()
      if (engine.current === eng) engine.current = null
    }
  }, [thumb])

  // before the scene, so the first fit already keeps the padded edges clear
  const padKey = fitPad ? `${fitPad.top ?? 0},${fitPad.right ?? 0},${fitPad.bottom ?? 0},${fitPad.left ?? 0}` : ''
  useLayoutEffect(() => {
    const [top, right, bottom, left] = (padKey || '0,0,0,0').split(',').map(Number)
    engine.current?.setFitPad({ top, right, bottom, left })
  }, [padKey, thumb])
  // a recreated engine (thumb toggled) needs the scene again, so thumb is a dependency here too
  useLayoutEffect(() => { engine.current?.setScene(scene, true) }, [scene, thumb])
  useEffect(() => { engine.current?.setReduced(reduced) }, [reduced])
  useEffect(() => { engine.current?.setPaused(paused) }, [paused])
  useEffect(() => { engine.current?.setSpeed(speed) }, [speed])
  const hitKey = hits.join('|')
  useLayoutEffect(() => {
    engine.current?.setHits(hitKey ? hitKey.split('|') : [], hitKey ? (id) => onHitRef.current?.(id) : null)
  }, [hitKey, thumb])
  useLayoutEffect(() => { engine.current?.setMarks(marks) }, [marks, scene, thumb])

  const desc = useMemo(() => (thumb ? '' : describeScene(scene)), [scene, thumb])
  return (
    <div ref={wrap} className={'sc-stage ' + (reduced ? 'sc-reduced ' : '') + (thumb ? 'sc-thumb-in ' : '') + className}>
      <svg ref={svg} className="sc-svg" role="img" aria-label={(label ? label + '. ' : '') + 'Scene: ' + desc} />
    </div>
  )
}
