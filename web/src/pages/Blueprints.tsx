/** Blueprints index: one card per kind of product, each grown from one server to large scale. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { blueprintIds, loadBlueprintEntries, type BlueprintEntry } from '../content/blueprints/load.ts'
import { Empty, PageHeader, Pill } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { BlueprintThumb } from '../viz/blueprint/Thumb.tsx'
import { shortScale } from '../viz/blueprint/ScaleTrack.tsx'
import '../viz/scene/scene.css'

export default function Blueprints() {
  const [list, setList] = useState<BlueprintEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    document.title = 'Blueprints'
    let live = true
    loadBlueprintEntries().then((l) => { if (live) setList(l) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Blueprints"
        title="Whole products, from one server to millions"
        lead="Pick a kind of product and grow it stage by stage. Each stage says what forced the change, what was added, the numbers it runs at and the signals that the next stage is coming. Click any part to see what it does."
      />
      {failed && <Empty title="Blueprints could not be loaded">Reload the page to try again.</Empty>}
      {!failed && !blueprintIds.length && <Empty title="No blueprints yet">Blueprints are being written.</Empty>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list
          ? list.map((b) => <li key={b.id}><BlueprintCard b={b} /></li>)
          : blueprintIds.map((id) => <li key={id} aria-hidden className="h-80 animate-pulse rounded-[0.875rem] bg-surface-2" />)}
      </ul>
      {list && list.length > 0 && (
        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-ink-3">
          Every number on these pages is a rough, illustrative order of magnitude: real systems vary with the product, the code and the cloud bill. The point is the shape of the growth, and the reasons each step is taken.
        </p>
      )}
    </div>
  )
}

function BlueprintCard({ b }: { b: BlueprintEntry }) {
  const first = b.stages[0]
  const last = b.stages[b.stages.length - 1]
  return (
    <Link to={`/blueprints/${b.id}`} className="card group flex h-full flex-col overflow-hidden transition-[border-color,transform] hover:-translate-y-0.5 hover:border-accent/60">
      <BlueprintThumb id={b.id} className="aspect-[16/9] border-b border-line" />
      <div className="flex flex-1 flex-col p-4">
        <h2 className="flex items-center gap-2 font-semibold leading-snug text-ink group-hover:text-accent-ink">
          <Icon name="blueprint" size={16} className="shrink-0 text-ink-3 group-hover:text-accent-ink" />{b.title}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-2">{b.blurb}</p>
        <p className="mt-1.5 text-xs italic leading-relaxed text-ink-3">{b.example}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {b.traits.map((t) => <Pill key={t}>{t}</Pill>)}
        </div>
        <div className="mt-auto flex items-center gap-2 pt-4 text-xs text-ink-3">
          <span aria-hidden className="flex items-center gap-[3px]">
            {b.stages.map((_, i) => (
              <span key={i} className={'rounded-full ' + (i === b.stages.length - 1 ? 'bg-accent' : 'bg-ink-3/50')} style={{ width: 5 + i, height: 5 + i }} />
            ))}
          </span>
          <span className="min-w-0 truncate" title={`${first?.scale} → ${last?.scale}`}>{b.stages.length} stages · {first ? shortScale(first.scale) : ''} → {last ? shortScale(last.scale) : ''}</span>
        </div>
      </div>
    </Link>
  )
}
