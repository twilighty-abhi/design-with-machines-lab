/**
 * Cloud & networking lab (/labs/cloud): one picker over every CloudScenario and
 * NetScenario. The layout wrapper is provided by the app shell.
 * The current scenario is mirrored in the `?s=` query parameter so it can be linked.
 */
import { useEffect, useState } from 'react'
import CloudViz from './CloudViz.tsx'
import NetViz from './NetViz.tsx'
import { cloudScenarios, netScenarios } from './meta.ts'
import { cx } from './ui.tsx'
import type { CloudScenario, NetScenario } from '../../types/viz.ts'

type Pick = { kind: 'cloud'; id: CloudScenario } | { kind: 'net'; id: NetScenario }
const all: (Pick & { title: string; blurb: string; group: string })[] = [
  ...netScenarios.map((s) => ({ kind: 'net' as const, id: s.id, title: s.title, blurb: s.blurb, group: s.group })),
  ...cloudScenarios.map((s) => ({ kind: 'cloud' as const, id: s.id, title: s.title, blurb: s.blurb, group: s.group })),
]
const groups = [...new Set(all.map((s) => s.group))]

function fromUrl(): string {
  if (typeof window === 'undefined') return all[0].id
  const s = new URLSearchParams(window.location.search).get('s')
  return s && all.some((x) => x.id === s) ? s : 'linux-processes'
}

export default function Page() {
  const [id, setId] = useState<string>(fromUrl)
  const cur = all.find((s) => s.id === id) ?? all[0]

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('s') === id) return
    url.searchParams.set('s', id)
    window.history.replaceState(window.history.state, '', url)
  }, [id])

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-ink">Cloud &amp; networking lab</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-ink-2">
          Interactive models of what happens beneath a deployed Go service: Linux processes, containers, Kubernetes,
          delivery pipelines and the network protocols in between. Every view is a <b>conceptual model</b> with its
          assumptions listed, real config you can copy, and links to the official docs.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Lab scenarios" className="lg:sticky lg:top-4 lg:self-start">
          <label className="mb-2 block lg:hidden">
            <span className="mb-1 block text-xs font-medium text-ink-3">Scenario</span>
            <select
              value={cur.id}
              onChange={(e) => setId(e.target.value)}
              className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            >
              {groups.map((g) => (
                <optgroup key={g} label={g}>
                  {all.filter((s) => s.group === g).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="hidden space-y-3 lg:block">
            {groups.map((g) => (
              <section key={g}>
                <h2 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{g}</h2>
                <ul className="space-y-0.5">
                  {all.filter((s) => s.group === g).map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setId(s.id)}
                        aria-current={s.id === cur.id ? 'page' : undefined}
                        title={s.blurb}
                        className={cx(
                          'w-full rounded-md px-2 py-1 text-left text-sm',
                          s.id === cur.id ? 'bg-accent-soft font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                        )}
                      >
                        {s.id === cur.id && <span aria-hidden className="mr-1 text-accent">▸</span>}
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </nav>

        <section className="min-w-0 space-y-2" aria-label={cur.title}>
          <p className="text-sm text-ink-3">{cur.blurb}</p>
          {cur.kind === 'cloud' ? <CloudViz key={cur.id} scenario={cur.id} /> : <NetViz key={cur.id} scenario={cur.id} />}
        </section>
      </div>
    </div>
  )
}
