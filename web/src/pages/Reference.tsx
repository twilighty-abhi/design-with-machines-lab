import { reference } from '../content/reference.ts'
import { Empty, Eyebrow } from '../components/ui.tsx'
import { Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'
import { useHashScroll } from './useHashScroll.ts'

export default function Reference() {
  useHashScroll()
  return (
    <div className="mx-auto flex max-w-6xl gap-8">
      <div className="min-w-0 max-w-3xl flex-1 space-y-8">
        <div>
          <Eyebrow>Quick reference</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Go at a glance</h1>
        </div>
        {!reference.length && <Empty title="Reference is being written" />}
        {reference.map((sec) => (
          <section key={sec.id} id={sec.id} className="scroll-mt-20">
            <h2 className="mb-3 text-xl font-semibold text-ink">{sec.title}</h2>
            <div className="space-y-3">
              {sec.items.map((it) => (
                <div key={it.title} className="rounded-lg border border-line bg-surface p-4">
                  <h3 className="text-sm font-semibold text-ink">{it.title}</h3>
                  {it.description && <Markdown text={it.description} className="text-sm" />}
                  {it.code && <div className="mt-2"><CodeBlock code={it.code} lang={/^\s*(go |\$ )/.test(it.code) ? 'text' : 'go'} compact /></div>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <nav aria-label="Sections" className="sticky top-20 hidden w-44 shrink-0 self-start lg:block">
        <ul className="space-y-1 text-xs">{reference.map((s) => <li key={s.id}><a href={`#${s.id}`} className="text-ink-3 hover:text-ink">{s.title}</a></li>)}</ul>
      </nav>
    </div>
  )
}
