import { reference } from '../content/reference.ts'
import { Empty, Eyebrow, PageHeader } from '../components/ui.tsx'
import { Markdown } from '../components/Markdown.tsx'
import { CodeBlock } from '../components/CodeBlock.tsx'
import { useHashScroll } from './useHashScroll.ts'

export default function Reference() {
  useHashScroll()
  return (
    <div className="mx-auto flex max-w-6xl gap-8">
      <div className="min-w-0 max-w-3xl flex-1 space-y-8">
        <PageHeader eyebrow="Quick reference" title="Go at a glance" lead="Syntax and commands to look up while you write code. Pick a section, then copy what you need." />
        {reference.length > 0 && <nav aria-label="Jump to section" className="-mt-2 flex flex-wrap gap-1.5 lg:hidden">{reference.map((s) => <a key={s.id} href={`#${s.id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-sm text-ink-2 hover:border-ink-3/50 hover:text-ink">{s.title}</a>)}</nav>}
        {!reference.length && <Empty title="Reference is being written" />}
        {reference.map((sec) => (
          <section key={sec.id} id={sec.id} className="scroll-mt-20">
            <h2 className="mb-3 flex items-baseline justify-between gap-3 border-b border-line pb-2 text-xl font-semibold tracking-tight text-ink">{sec.title}<span className="text-xs font-normal text-ink-3">{sec.items.length} item{sec.items.length === 1 ? '' : 's'}</span></h2>
            <div className="space-y-3">
              {sec.items.map((it) => (
                <div key={it.title} className="card p-4">
                  <h3 className="font-semibold text-ink">{it.title}</h3>
                  {it.description && <Markdown text={it.description} className="mt-0.5 text-[0.9375rem]" />}
                  {it.code && <div className="mt-2"><CodeBlock code={it.code} lang={/^\s*(go |\$ )/.test(it.code) ? 'text' : 'go'} compact /></div>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <nav aria-label="Sections" className="sticky top-20 hidden max-h-[calc(100vh-6rem)] w-48 shrink-0 self-start overflow-y-auto lg:block">
        <Eyebrow>On this page</Eyebrow>
        <ul className="space-y-0.5 border-l border-line text-sm">{reference.map((s) => <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-ink-2 hover:border-accent hover:text-ink">{s.title}</a></li>)}</ul>
      </nav>
    </div>
  )
}
