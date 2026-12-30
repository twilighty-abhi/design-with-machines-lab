/**
 * React shell around SceneEngine: owns one <svg>, forwards scene / speed / pause / reduced
 * motion to the engine, and tells it when it is off-screen or the tab is hidden so the
 * animation loop sleeps. React never re-renders per frame.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Scene } from '../../types/story.ts'
import { useReducedMotion } from '../kit.tsx'
import { SceneEngine, describeScene } from './engine.ts'
import './scene.css'

export function SceneStage({ scene, paused = false, speed = 1, className = '', label, thumb = false }: {
  scene: Scene
  paused?: boolean
  speed?: number
  className?: string
  /** Accessible name prefix, e.g. the step title. */
  label?: string
  thumb?: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const engine = useRef<SceneEngine | null>(null)
  const reduced = useReducedMotion()

  useLayoutEffect(() => {
    const el = svg.current
    const host = wrap.current
    if (!el || !host) return
    const eng = new SceneEngine(el, { thumb, reduced })
    engine.current = eng
    const r = host.getBoundingClientRect()
    eng.resize(r.width, r.height)
    let onScreen = true
    const sync = () => eng.setVisible(onScreen && document.visibilityState === 'visible')
    const io = new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); sync() }, { rootMargin: '80px' })
    io.observe(host)
    const ro = new ResizeObserver((es) => {
      const b = es[0]?.contentRect
      if (b) eng.resize(b.width, b.height)
    })
    ro.observe(host)
    document.addEventListener('visibilitychange', sync)
    return () => {
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', sync)
      eng.destroy()
      engine.current = null
    }
    // the engine lives as long as the element; props below are pushed into it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumb])

  useLayoutEffect(() => { engine.current?.setScene(scene, true) }, [scene])
  useEffect(() => { engine.current?.setReduced(reduced) }, [reduced])
  useEffect(() => { engine.current?.setPaused(paused) }, [paused])
  useEffect(() => { engine.current?.setSpeed(speed) }, [speed])

  const desc = describeScene(scene)
  return (
    <div ref={wrap} className={'sc-stage ' + (reduced ? 'sc-reduced ' : '') + className}>
      <svg ref={svg} className="sc-svg" role="img" aria-label={(label ? label + '. ' : '') + 'Scene: ' + desc} />
    </div>
  )
}
