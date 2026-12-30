/** Renders cheatsheet cards and every CheatBlock kind, densely and print-friendly. */
import { Link } from 'react-router-dom'
import type { CheatBlock, CheatCard } from '../../types/cheatsheet.ts'
import { storyEntries } from '../../content/stories/catalog.ts'
import { lessonIndex } from '../../content/catalog.ts'
import { Inline } from '../../components/Markdown.tsx'
import { CodeBlock } from '../../components/CodeBlock.tsx'
import { Callout } from '../../components/ui.tsx'
import { Icon } from '../../components/icons.tsx'

export function CheatBlockView({ b }: { b: CheatBlock }) {
  switch (b.kind) {
    case 'table':
      return (
        <div className="cs-scroll -mx-1 overflow-x-auto px-1">
          <table className="cs-table">
            <thead><tr>{b.head.map((h, i) => <th key={i} scope="col"><Inline text={h} /></th>)}</tr></thead>
            <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => j === 0 ? <th key={j} scope="row"><Inline text={c} /></th> : <td key={j}><Inline text={c} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      )
    case 'list':
      return <ul className="cs-list">{b.items.map((it, i) => <li key={i}><Inline text={it} /></li>)}</ul>
    case 'steps':
      return <ol className="cs-steps">{b.items.map((it, i) => <li key={i}><Inline text={it} /></li>)}</ol>
    case 'tip':
    case 'warn':
      return <Callout tone={b.kind} className="cs-callout text-[0.8125rem] leading-relaxed"><Inline text={b.text} /></Callout>
    case 'numbers':
      return (
        <dl className="cs-nums">
          {b.items.map((it, i) => (
            <div key={i} className="cs-num">
              <dt className="mt-0.5 text-[0.75rem] leading-snug text-ink-3"><Inline text={it.label} /></dt>
              <dd className="font-mono text-[0.95rem] font-semibold leading-snug tabular-nums tracking-tight text-ink">{it.value}</dd>
            </div>
          ))}
        </dl>
      )
    case 'symptoms':
      return (
        <div className="cs-scroll -mx-1 overflow-x-auto px-1">
          <table className="cs-table cs-symptoms">
            <thead><tr><th scope="col">If you see</th><th scope="col"><span aria-hidden>→ </span>Likely</th><th scope="col"><span aria-hidden>→ </span>Do</th></tr></thead>
            <tbody>{b.rows.map((r, i) => <tr key={i}><th scope="row"><Inline text={r.see} /></th><td><Inline text={r.likely} /></td><td><Inline text={r.act} /></td></tr>)}</tbody>
          </table>
        </div>
      )
    case 'code':
      return (
        <figure className="cs-code">
          <CodeBlock code={b.code} compact />
          {b.caption && <figcaption className="mt-1.5 text-[0.75rem] leading-snug text-ink-3"><Inline text={b.caption} /></figcaption>}
        </figure>
      )
  }
}

/**
 * Cards that need room take the full width: tables of three or more columns, symptom rows,
 * long lists of numbers and code with long lines.
 */
export const isWide = (card: CheatCard) => card.blocks.some((b) =>
  (b.kind === 'table' && b.head.length >= 3) || b.kind === 'symptoms' || (b.kind === 'numbers' && b.items.length >= 5) ||
  (b.kind === 'code' && b.code.split('\n').some((l) => l.replace(/\t/g, '    ').length > 44)))

export function CheatCardView({ card }: { card: CheatCard }) {
  const see = card.see ?? []
  const lessons = card.lessons ?? []
  return (
    <article className={'cs-card card' + (isWide(card) ? ' cs-wide' : '')}>
      <h3 className="cs-card-title">{card.title}</h3>
      <div className="cs-blocks">{card.blocks.map((b, i) => <CheatBlockView key={i} b={b} />)}</div>
      {(see.length > 0 || lessons.length > 0) && (
        <ul className="cs-see" aria-label="Learn more">
          {see.map((r, i) => {
            const s = storyEntries.find((e) => e.id === r.story)
            return (
              <li key={'s' + i}>
                <Link to={`/stories/${r.story}${r.step ? `?step=${r.step + 1}` : ''}`} className="cs-chip">
                  <Icon name="stories" size={12} />{s?.title ?? r.story}{r.step !== undefined && <span className="text-ink-3"> · step {r.step + 1}</span>}
                </Link>
              </li>
            )
          })}
          {lessons.map((l) => (
            <li key={l}>
              <Link to={`/lesson/${l}`} className="cs-chip"><Icon name="book" size={12} />{lessonIndex[l]?.title ?? l}</Link>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
