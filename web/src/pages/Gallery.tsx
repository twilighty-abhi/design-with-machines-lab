import { useState } from 'react'
import { Empty, Eyebrow } from '../components/ui.tsx'
import { Viz } from '../viz/index.tsx'
import { galleryA } from '../viz/gallery-a.tsx'
import { galleryB } from '../viz/gallery-b.tsx'
import { galleryC } from '../viz/gallery-c.tsx'
import { archGallery } from '../labs/arch/gallery.ts'
import { distGallery } from '../labs/dist/gallery.ts'
import { dbGallery } from '../labs/dblab/gallery.ts'
import { scaleGallery } from '../labs/scale/gallery.ts'
import { cloudGallery } from '../labs/cloud/gallery.ts'
import { sdVizGallery } from '../viz/sd/gallery.ts'

export default function Lab() {
  const items = [...galleryA, ...galleryB, ...galleryC, ...archGallery, ...distGallery, ...dbGallery, ...scaleGallery, ...cloudGallery, ...sdVizGallery]
  const [sel, setSel] = useState(0)
  const it = items[sel]
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <Eyebrow>Visual lab</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Every visualizer, in one place</h1>
        <p className="mt-1 max-w-2xl text-ink-2">The same interactive models used inside lessons. Badges tell you whether a view shows exact Go behavior or a conceptual model.</p>
      </div>
      {!items.length ? <Empty title="Visualizers are being built" /> : (
        <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
          <ul className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5" aria-label="Visualizations">
            {items.map((x, i) => (
              <li key={i} className="shrink-0"><button type="button" onClick={() => setSel(i)} aria-current={i === sel} className={'w-full rounded-lg px-3 py-1.5 text-left text-sm ' + (i === sel ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2/60')}>{x.title}</button></li>
            ))}
          </ul>
          <div className="min-w-0">{it && <Viz key={sel} spec={it.spec} />}</div>
        </div>
      )}
    </div>
  )
}
