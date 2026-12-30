/** One practice item: an incident, a spot-it scene, a drill or a quick check. */
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { PracticeItem } from '../types/practice.ts'
import { loadPractice } from '../content/practice/load.ts'
import { storyParts } from '../content/stories/catalog.ts'
import { useProgress } from '../store/progress.ts'
import { Empty, Pill } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { useReducedMotion } from '../viz/kit.tsx'
import { kindMeta, levelLabel, recordLabel } from '../viz/practice/common.tsx'
import { IncidentView } from '../viz/practice/IncidentView.tsx'
import { SpotView } from '../viz/practice/SpotView.tsx'
import { DrillView } from '../viz/practice/DrillView.tsx'
import { QuizView } from '../viz/practice/QuizView.tsx'
import '../viz/scene/scene.css'
import '../viz/practice/practice.css'

export default function PracticeItemPage() {
  const { id = '' } = useParams()
  const [loaded, setLoaded] = useState<{ id: string; item: PracticeItem | null } | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadPractice(id).then((it) => { if (live) setLoaded({ id, item: it ?? null }) }, () => { if (live) setLoaded({ id, item: null }) })
    return () => { live = false }
  }, [id])
  const item = loaded?.id === id ? loaded.item : undefined
  useEffect(() => { if (item) document.title = `${item.title} · Practice` }, [item])

  if (item === undefined) return <div className="mx-auto max-w-7xl space-y-4"><div className="h-20 animate-pulse rounded-xl bg-surface-2" /><div className="h-[28rem] animate-pulse rounded-xl bg-surface-2" aria-label="Loading practice item" /></div>
  if (item === null) {
    return (
      <div className="mx-auto max-w-3xl">
        <Empty title="This practice item does not exist">
          <Link to="/practice" className="text-accent-ink hover:underline">Back to Practice</Link>
        </Empty>
      </div>
    )
  }
  return <ItemView key={item.id} item={item} />
}

function ItemView({ item }: { item: PracticeItem }) {
  const reduced = useReducedMotion()
  const rec = useProgress((s) => s.practiceDone?.[item.id])
  const k = kindMeta[item.kind]
  const part = storyParts.find((p) => p.id === item.part)
  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-5">
        <Link to="/practice" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-accent-ink"><Icon name="arrowLeft" size={14} />Practice</Link>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Pill tone="accent"><Icon name={k.icon} size={12} />{k.label}</Pill>
          {part && <Link to={`/practice?part=${part.id}`} className="inline-flex rounded-full hover:ring-1 hover:ring-line"><Pill>{part.title}</Pill></Link>}
          <Pill>{levelLabel[item.level]}</Pill>
          <Pill><Icon name="review" size={12} />{item.minutes} min</Pill>
          {rec && <Pill tone="ok"><Icon name="check" size={12} />{recordLabel(item.kind, rec)}</Pill>}
        </div>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-tight tracking-tight text-ink sm:text-[1.875rem]">{item.title}</h1>
        <p className="mt-1 max-w-3xl text-[0.9375rem] leading-relaxed text-ink-2">{item.blurb}</p>
      </header>
      {item.kind === 'incident' && <IncidentView item={item} reduced={reduced} />}
      {item.kind === 'spot' && <SpotView item={item} reduced={reduced} />}
      {item.kind === 'drill' && <DrillView item={item} reduced={reduced} />}
      {item.kind === 'quiz' && <QuizView item={item} reduced={reduced} />}
    </div>
  )
}
