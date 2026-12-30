import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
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

const items = [...galleryA, ...galleryB, ...galleryC, ...archGallery, ...distGallery, ...dbGallery, ...scaleGallery, ...cloudGallery, ...sdVizGallery]

export default function Lab() {
  // The selection lives in the URL (?v=N) so a visual can be linked to and survives a reload.
  const [params, setParams] = useSearchParams()
  const raw = Number(params.get('v'))
  const sel = Number.isInteger(raw) && raw >= 0 && raw < items.length ? raw : 0
  const setSel = (i: number) => setParams((p) => { const n = new URLSearchParams(p); n.set('v', String(i)); return n }, { replace: true })
  const it = items[sel]
  const listRef = useRef<HTMLUListElement>(null)
  // Keep the selected entry visible in the (scrolling) list, without scrolling the page.
  useEffect(() => {
    const list = listRef.current
    const btn = list?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!list || !btn) return
    const lr = list.getBoundingClientRect(), br = btn.getBoundingClientRect()
    if (br.top < lr.top || br.bottom > lr.bottom) list.scrollTop += br.top - lr.top - lr.height / 2 + br.height / 2
    if (br.left < lr.left || br.right > lr.right) list.scrollLeft += br.left - lr.left - lr.width / 2 + br.width / 2
  }, [sel])
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <Eyebrow>Visual lab</Eyebrow>
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Every visualizer, in one place</h1>
        <p className="mt-1 max-w-2xl text-ink-2">The same interactive models used inside lessons. Badges tell you whether a view shows exact Go behavior or a conceptual model.</p>
      </div>
      {!items.length ? <Empty title="Visualizers are being built" /> : (
        <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
          <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
            <div className="mb-2 flex items-center gap-1.5 text-xs text-ink-3">
              <button type="button" onClick={() => setSel(Math.max(0, sel - 1))} aria-disabled={sel === 0} aria-label="Previous visual" className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-2 hover:bg-surface-2 aria-disabled:opacity-40">◀</button>
              <button type="button" onClick={() => setSel(Math.min(items.length - 1, sel + 1))} aria-disabled={sel === items.length - 1} aria-label="Next visual" className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-2 hover:bg-surface-2 aria-disabled:opacity-40">▶</button>
              <span className="font-mono tabular-nums" aria-live="polite">{sel + 1} / {items.length}</span>
            </div>
            <ul ref={listRef} className="flex gap-1 overflow-x-auto pb-1 lg:block lg:max-h-[calc(100vh-9rem)] lg:space-y-0.5 lg:overflow-y-auto lg:overflow-x-visible lg:pb-0 lg:pr-1" aria-label="Visualizations">
              {items.map((x, i) => (
                <li key={i} className="shrink-0"><button type="button" onClick={() => setSel(i)} aria-current={i === sel} className={'w-full rounded-lg px-3 py-1.5 text-left text-sm ' + (i === sel ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2/60')}>{x.title}</button></li>
              ))}
            </ul>
          </div>
          <div className="min-w-0">{it && <Viz key={sel} spec={it.spec} />}</div>
        </div>
      )}
    </div>
  )
}
