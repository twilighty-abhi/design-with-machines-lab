/**
 * One blueprint: a kind of product grown from one server to large scale, one stage at a time.
 * The stage lives in the URL (?stage=3, 1-based). The scene tweens between stages like a story;
 * click a part in the scene (or pick it from the Parts list) to see what it is and why it is there.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { Blueprint } from '../types/blueprint.ts'
import { blueprintIds, loadBlueprint } from '../content/blueprints/load.ts'
import { lessonIndex } from '../content/catalog.ts'
import { Inline, Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'
import { Callout, Empty, Pill, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { FidelityBadge, useReducedMotion } from '../viz/kit.tsx'
import { SceneStage } from '../viz/scene/SceneStage.tsx'
import type { EntityMark } from '../viz/scene/engine.ts'
import { PacketLegend } from '../viz/scene/Player.tsx'
import { useStoryKeys } from '../viz/scene/chapters.ts'
import { GaugeStrip } from '../viz/blueprint/Gauges.tsx'
import { ScaleTrack } from '../viz/blueprint/ScaleTrack.tsx'
import { ChangeList } from '../viz/blueprint/Changes.tsx'
import { PartPanel, PartsList, type PartItem } from '../viz/blueprint/Parts.tsx'
import '../viz/blueprint/blueprint.css'

export default function BlueprintPage() {
  const { id = '' } = useParams()
  const [loaded, setLoaded] = useState<{ id: string; bp: Blueprint | null } | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadBlueprint(id).then((b) => { if (live) setLoaded({ id, bp: b ?? null }) }, () => { if (live) setLoaded({ id, bp: null }) })
    return () => { live = false }
  }, [id])
  const bp = loaded?.id === id ? loaded.bp : undefined
  useEffect(() => { if (bp) document.title = `${bp.title} · Blueprints` }, [bp])

  if (bp === undefined) return <div className="mx-auto max-w-7xl space-y-4"><div className="h-24 animate-pulse rounded-xl bg-surface-2" /><div className="h-[28rem] animate-pulse rounded-xl bg-surface-2" aria-label="Loading blueprint" /></div>
  if (bp === null) {
    return (
      <div className="mx-auto max-w-3xl">
        <Empty title="This blueprint is not written yet">
          <Link to="/blueprints" className="text-accent-ink hover:underline">Back to all blueprints</Link>
        </Empty>
      </div>
    )
  }
  return <BlueprintView key={bp.id} bp={bp} />
}

function BlueprintView({ bp }: { bp: Blueprint }) {
  const n = bp.stages.length
  const [params, setParams] = useSearchParams()
  const raw = parseInt(params.get('stage') ?? '1', 10)
  const index = Math.max(0, Math.min(n - 1, (Number.isFinite(raw) ? raw : 1) - 1))
  const stage = bp.stages[index]
  const reduced = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const panel = useRef<HTMLElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const focusPanel = useRef(false)

  const at = useRef(index)
  useLayoutEffect(() => { at.current = index }, [index])
  const go = useCallback((i: number) => {
    const to = Math.max(0, Math.min(n - 1, i))
    at.current = to
    setParams((p) => { const q = new URLSearchParams(p); if (to === 0) q.delete('stage'); else q.set('stage', String(to + 1)); return q }, { replace: true })
  }, [n, setParams])
  useStoryKeys({ prev: () => go(at.current - 1), next: () => go(at.current + 1), first: () => go(0), last: () => go(n - 1), togglePause: () => setPaused((p) => !p) })

  // parts present in this stage, in scene order; "new" when the previous stage did not have them
  const items: PartItem[] = useMemo(() => {
    const prev = bp.stages[index - 1]?.scene.entities
    return Object.entries(stage.scene.entities)
      .filter(([eid]) => bp.parts[eid])
      .map(([eid, e]) => ({ id: eid, part: bp.parts[eid], kind: e.kind, isNew: index > 0 && !!prev && !prev[eid] }))
  }, [bp, stage, index])
  const hits = useMemo(() => items.map((i) => i.id), [items])
  const reserve = useMemo(() => bp.stages.map((s) => s.values), [bp])
  const current = selected ? items.find((i) => i.id === selected) ?? null : null
  // a part that is not in this stage closes its panel
  useEffect(() => { if (selected && !current) setSelected(null) }, [selected, current])
  const marks = useMemo<Record<string, EntityMark>>(() => (current ? { [current.id]: 'focus' } : {}), [current])
  const since = useMemo(() => {
    if (!current) return null
    const i = bp.stages.findIndex((s) => s.scene.entities[current.id])
    return i >= 0 ? { index: i, title: bp.stages[i].title } : null
  }, [bp, current])

  const pick = useCallback((pid: string, fromKeyboard: boolean) => {
    opener.current = fromKeyboard ? (document.activeElement as HTMLElement | null) : null
    focusPanel.current = fromKeyboard
    setSelected((s) => (s === pid ? null : pid))
  }, [])
  const close = useCallback(() => {
    setSelected(null)
    const o = opener.current
    opener.current = null
    if (o && document.contains(o)) o.focus()
  }, [])
  useEffect(() => {
    if (!current) return
    const el = panel.current
    if (!el) return
    if (focusPanel.current) el.focus({ preventScroll: true })
    focusPanel.current = false
    const r = el.getBoundingClientRect()
    if (r.top < 64 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [current, reduced])
  useEffect(() => {
    if (!current) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, close])

  const pos = blueprintIds.indexOf(bp.id)
  const prevId = pos > 0 ? blueprintIds[pos - 1] : undefined
  const nextId = pos >= 0 ? blueprintIds[pos + 1] : undefined
  const last = index === n - 1

  return (
    <div className="mx-auto max-w-[88rem] space-y-5">
      <header className="space-y-3">
        <div className="min-w-0">
          <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">
            <Link to="/blueprints" className="hover:text-accent-ink">Blueprints</Link>
            <span aria-hidden>/</span>
            <span>{n} stages</span>
          </p>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-[2rem]">{bp.title}</h1>
          <p className="mt-1.5 max-w-3xl text-[0.9375rem] leading-relaxed text-ink-2">{bp.blurb}</p>
          <p className="mt-1 max-w-3xl text-sm italic text-ink-3">{bp.example}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {bp.traits.map((t) => <Pill key={t}>{t}</Pill>)}
          <details className="group text-xs text-ink-3">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-full px-2 py-0.5 hover:bg-surface-2 hover:text-ink-2 [&::-webkit-details-marker]:hidden">
              <Icon name="info" size={13} />What the numbers assume
            </summary>
            <div className="mt-1.5 max-w-2xl rounded-lg border border-line bg-surface-2/60 px-3 py-2 leading-relaxed text-ink-2">
              <FidelityBadge fidelity="model" note={bp.assumes} />
              <p className="mt-1.5">{bp.assumes} Every number here is rough and illustrative: use it for the order of magnitude, not as a quote.</p>
            </div>
          </details>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
        {/*
          On wide screens the scene column sticks beside the reading column. It is a flex column
          capped at the viewport height: the scene shrinks to make room, so the slider, legend and
          parts list under it are always on screen (a sticky box taller than the screen would hide
          them until the end of the page).
        */}
        <section aria-label="Scene" className="min-w-0 space-y-2.5 xl:sticky xl:top-20 xl:flex xl:max-h-[calc(100vh-6rem)] xl:flex-col">
          <div className="shrink-0"><GaugeStrip gauges={bp.gauges} values={stage.values} reserve={reserve} reduced={reduced} /></div>
          <div className="bp-scene relative aspect-[4/3] max-h-[64vh] min-h-[260px] w-full overflow-hidden rounded-2xl border border-line shadow-card sm:aspect-[16/10] xl:max-h-none xl:min-h-[240px] xl:shrink">
            <SceneStage
              scene={stage.scene}
              paused={paused}
              label={`Stage ${index + 1}: ${stage.title}, ${stage.scale}`}
              hits={hits}
              onHit={(pid) => pick(pid, false)}
              marks={marks}
              className="absolute inset-0"
            />
          </div>
          <div className="shrink-0"><ScaleTrack stages={bp.stages} index={index} onPick={go} /></div>
          <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <PacketLegend legend={bp.legend} />
            {!reduced ? (
              <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} title={paused ? 'Resume packets (Space)' : 'Pause packets (Space)'} className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-xs font-medium text-ink-2 hover:text-ink">
                <Icon name={paused ? 'play' : 'pause'} size={13} />{paused ? 'Resume' : 'Pause'}
              </button>
            ) : <span className="text-xs text-ink-3">Motion reduced · flows as arrows</span>}
          </div>
        </section>

        {/* the parts list heads the reading column, so the panel it opens appears right under it */}
        <div className="min-w-0 space-y-4">
          <PartsList items={items} selected={current?.id ?? null} onPick={(pid) => pick(pid, true)} />
          {current && <PartPanel ref={panel} item={current} since={since} onClose={close} />}
          <article key={index} className="bp-stage-enter bp-text card p-5" aria-labelledby="bp-stage-title">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-accent-ink">
              Stage {index + 1} of {n} <span className="text-ink-3">· {stage.scale}</span>
            </p>
            <h2 id="bp-stage-title" className="mt-1 text-[1.375rem] font-semibold leading-snug tracking-tight text-ink">{stage.title}</h2>
            {stage.trigger && (
              <Callout tone="warn" title="What forced this" className="mt-3 text-[0.9375rem] leading-relaxed">
                <Inline text={stage.trigger} />
              </Callout>
            )}
            <div className="mt-3">
              {stage.body.map((p, i) => <Markdown key={i} text={p} className="text-[0.9875rem] [&+&]:mt-3" />)}
            </div>
            {stage.changes.length > 0 && <div className="mt-4"><ChangeList lines={stage.changes} /></div>}
            {stage.watch.length > 0 && (
              <div className="mt-4 rounded-xl border border-e-func/40 bg-e-func/[0.07] px-4 py-3">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-e-func">
                  <Icon name="eye" size={14} />{last ? 'Watch for' : 'Watch for: time for the next stage'}
                </h3>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-2 marker:text-e-func">
                  {stage.watch.map((w) => <li key={w}><Inline text={w} /></li>)}
                </ul>
              </div>
            )}
            {stage.go && (
              <figure className="mt-5">
                <CodeBlock code={stage.go.code} title="Go" compact />
                <figcaption className="mt-2 text-sm leading-relaxed text-ink-2">
                  <Inline text={stage.go.caption} />
                  {stage.go.lesson && (
                    <Link to={`/lesson/${stage.go.lesson}`} className="mt-1.5 flex items-center gap-1 font-medium text-accent-ink hover:underline">
                      <Icon name="play" size={13} />Run it for real: {lessonIndex[stage.go.lesson]?.title ?? stage.go.lesson}
                    </Link>
                  )}
                </figcaption>
              </figure>
            )}
            <div className="mt-5 flex items-center gap-2 border-t border-line pt-4">
              <button type="button" onClick={() => go(index - 1)} disabled={index === 0} className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40">
                <Icon name="arrowLeft" size={15} />Back
              </button>
              {!last ? (
                <button type="button" onClick={() => go(index + 1)} className="inline-flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent hover:bg-accent/90">
                  <span className="truncate">Grow: {bp.stages[index + 1].title}</span><Icon name="arrowRight" size={15} />
                </button>
              ) : (
                <span className="flex-1 text-sm text-ink-3">Largest stage. Read how to think about growing it below.</span>
              )}
            </div>
            <p className="mt-3 hidden text-xs text-ink-3 md:block">Keys: ← → stage · Home / End first and last · Space pause · Esc close part</p>
          </article>
          {/* a short announcement per stage (last, so it adds no gap); the article is far too long to read out on every step */}
          <p className="sr-only" role="status">Stage {index + 1} of {n}: {stage.title}, {stage.scale}</p>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 pt-2 lg:grid-cols-2">
        <section className={cx('card p-5', last && 'ring-2 ring-accent/40')} aria-labelledby="bp-thinking">
          <h2 id="bp-thinking" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.07em] text-accent-ink"><Icon name="bulb" size={15} />How to think about growing this</h2>
          <ol className="bp-text mt-3 space-y-2.5">
            {bp.thinking.map((t, i) => (
              <li key={t} className="flex items-start gap-3 text-[0.9375rem] leading-relaxed text-ink-2">
                <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft font-mono text-xs font-bold text-accent-ink">{i + 1}</span>
                <span className="min-w-0"><Inline text={t} /></span>
              </li>
            ))}
          </ol>
        </section>
        <section className="card p-5" aria-labelledby="bp-lessons">
          <h2 id="bp-lessons" className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">Lessons that build these parts</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {bp.lessons.map((lid) => {
              const l = lessonIndex[lid]
              return (
                <li key={lid}>
                  <Link to={`/lesson/${lid}`} className="group flex h-full items-start gap-2.5 rounded-xl border border-line bg-surface p-3 hover:border-accent/60">
                    <Icon name="book" size={16} className="mt-0.5 text-ink-3 group-hover:text-accent-ink" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium leading-snug text-ink group-hover:text-accent-ink">{l?.title ?? lid}</span>
                      {l && <span className="text-xs text-ink-3">Lesson · {l.minutes} min</span>}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      </div>

      <nav aria-label="More blueprints" className="flex flex-wrap items-stretch justify-between gap-3 border-t border-line pt-4">
        {prevId ? <BlueprintNavLink id={prevId} dir="prev" /> : <span />}
        <Link to="/blueprints" className="self-center text-sm text-ink-3 hover:text-accent-ink">All blueprints</Link>
        {nextId ? <BlueprintNavLink id={nextId} dir="next" /> : <span />}
      </nav>
    </div>
  )
}

function BlueprintNavLink({ id, dir }: { id: string; dir: 'prev' | 'next' }) {
  const [title, setTitle] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    loadBlueprint(id).then((b) => { if (live && b) setTitle(b.title) }, () => {})
    return () => { live = false }
  }, [id])
  return (
    <Link to={`/blueprints/${id}`} className={cx('group min-w-0 rounded-xl px-3 py-2 hover:bg-surface-2', dir === 'next' && 'text-right')}>
      <span className={cx('flex items-center gap-1 text-xs text-ink-3', dir === 'next' && 'justify-end')}>
        {dir === 'prev' && <Icon name="arrowLeft" size={13} />}{dir === 'prev' ? 'Previous blueprint' : 'Next blueprint'}{dir === 'next' && <Icon name="arrowRight" size={13} />}
      </span>
      <span className="block truncate font-medium text-ink group-hover:text-accent-ink">{title ?? '…'}</span>
    </Link>
  )
}
