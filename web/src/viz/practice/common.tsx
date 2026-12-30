/** Shared bits of the practice pages: kind and verdict labels, the thinking list, links, keys. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PracticeItem, StoryRef, Verdict } from '../../types/practice.ts'
import type { StoryGo } from '../../types/story.ts'
import { storyEntries } from '../../content/stories/catalog.ts'
import { lessonIndex } from '../../content/catalog.ts'
import { flatById } from '../../lib/course.ts'
import { Icon, type IconName } from '../../components/icons.tsx'
import { CodeBlock } from '../../components/CodeBlock.tsx'
import { Inline } from '../../components/Markdown.tsx'
import { cx } from '../../components/ui.tsx'

export const kindMeta: Record<PracticeItem['kind'], { label: string; plural: string; icon: IconName; verb: string }> = {
  incident: { label: 'Incident', plural: 'Incidents', icon: 'flame', verb: 'Pick a fix and watch what happens' },
  spot: { label: 'Spot it', plural: 'Spot it', icon: 'eye', verb: 'Click the parts that answer the question' },
  drill: { label: 'Drill', plural: 'Drills', icon: 'bolt', verb: 'Fresh numbers every round' },
  quiz: { label: 'Quick check', plural: 'Quick checks', icon: 'list', verb: 'A few scenario questions' },
}
export const kindOrder: PracticeItem['kind'][] = ['incident', 'spot', 'drill', 'quiz']

export const levelLabel = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' } as const

export const verdictMeta: Record<Verdict, { label: string; icon: IconName; text: string; box: string; chip: string }> = {
  best: { label: 'Best move', icon: 'check', text: 'text-ok', box: 'border-ok/45 bg-ok/5', chip: 'border-ok/50 bg-ok/10 text-ok' },
  ok: { label: 'Works, but', icon: 'warn', text: 'text-warn', box: 'border-warn/50 bg-warn/10', chip: 'border-warn/50 bg-warn/10 text-warn' },
  bad: { label: 'Makes it worse', icon: 'x', text: 'text-err', box: 'border-err/45 bg-err/5', chip: 'border-err/50 bg-err/10 text-err' },
}

/** How a finished item reads on its card and header, e.g. "Best move first", "Done · 80%". */
export function recordLabel(kind: PracticeItem['kind'], rec: { score?: number; best?: boolean }): string {
  if (kind === 'incident') return rec.best ? 'Best move first' : rec.score === 0.5 ? 'Done · first pick worked' : 'Done · first pick backfired'
  if (kind === 'spot' && rec.best) return 'Done · no misses'
  return rec.score !== undefined ? `Done · best ${Math.round(rec.score * 100)}%` : 'Done'
}

/** A small seeded generator (mulberry32): the same seed always gives the same numbers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const newSeed = () => (Math.random() * 2 ** 31) >>> 0

/** `/stories/<id>?step=<n+1>`; StoryPage reads ?step as 1-based. */
export function storyHref(r: StoryRef): string {
  return `/stories/${r.story}${r.step ? `?step=${r.step + 1}` : ''}`
}

export function StoryLink({ see, className = '' }: { see: StoryRef; className?: string }) {
  const e = storyEntries.find((x) => x.id === see.story)
  return (
    <Link to={storyHref(see)} className={cx('inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink hover:underline', className)}>
      <Icon name="stories" size={14} />
      See it in the story: {e?.title ?? see.story}{see.step !== undefined ? `, step ${see.step + 1}` : ''}
    </Link>
  )
}

export function GoExcerpt({ go }: { go: StoryGo }) {
  return (
    <figure className="mt-4">
      <CodeBlock code={go.code} title="Go" compact />
      <figcaption className="mt-2 text-sm leading-relaxed text-ink-2">
        <Inline text={go.caption} />
        {go.lesson && (
          <Link to={`/lesson/${go.lesson}`} className="mt-1.5 flex items-center gap-1 font-medium text-accent-ink hover:underline">
            <Icon name="play" size={13} />Run it for real: {lessonIndex[go.lesson]?.title ?? go.lesson}
          </Link>
        )}
      </figcaption>
    </figure>
  )
}

/** "How would you reason?": the questions an experienced engineer asks before choosing. */
export function ThinkingList({ items, open, onToggle, title = 'How would you reason?' }: { items: string[]; open: boolean; onToggle: () => void; title?: string }) {
  if (!items.length) return null
  return (
    <section className="rounded-xl border border-accent/30 bg-accent-soft/40">
      <h3>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-accent-ink hover:bg-accent-soft/60">
          <Icon name="brain" size={16} />
          <span className="flex-1">{title}</span>
          <span className="text-xs font-medium text-ink-3">{open ? 'Hide' : `${items.length} questions`}</span>
          <span aria-hidden className={cx('text-ink-3 transition-transform', open && 'rotate-90')}>›</span>
        </button>
      </h3>
      {open && (
        <ol className="space-y-1.5 px-3.5 pb-3 text-sm leading-relaxed text-ink-2">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2.5">
              <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface text-[0.6875rem] font-semibold tabular-nums text-accent-ink ring-1 ring-accent/30">{i + 1}</span>
              <span className="min-w-0"><Inline text={t} /></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export function LessonLinks({ ids }: { ids?: string[] }) {
  const list = (ids ?? []).filter((id) => lessonIndex[id])
  if (!list.length) return null
  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">Go deeper</h3>
      <ul className="mt-2 space-y-1.5">
        {list.map((id) => (
          <li key={id}>
            <Link to={`/lesson/${id}`} className="group flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:border-accent/60">
              <Icon name="book" size={15} className="mt-0.5 text-ink-3 group-hover:text-accent-ink" />
              <span className="min-w-0">
                <span className="block font-medium text-ink group-hover:text-accent-ink">{lessonIndex[id]!.title}</span>
                {flatById[id] && <span className="block text-xs text-ink-3">{flatById[id].level.id.toUpperCase()} · {flatById[id].module.title}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Number keys 1–9 call `pick(n - 1)` unless the learner is typing or a dialog is open. */
export function useNumberKeys(pick: (i: number) => void, enabled = true) {
  const ref = useRef(pick)
  useLayoutEffect(() => { ref.current = pick })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (document.querySelector('[role="dialog"]')) return
      if (!/^[1-9]$/.test(e.key)) return
      e.preventDefault()
      ref.current(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

/** Remembers a toggle; used for the thinking list (open before choosing, folded after). */
export function useToggle(initial: boolean): [boolean, () => void, (v: boolean) => void] {
  const [v, set] = useState(initial)
  return [v, () => set((x) => !x), set]
}
