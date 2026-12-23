/**
 * Renderer for the content Md subset (see src/types/content.ts). No HTML is
 * ever injected: everything becomes React elements.
 */
import { Fragment, type ReactNode } from 'react'
import { CodeBlock } from './CodeBlock.tsx'

function inline(text: string, keyBase = ''): ReactNode[] {
  const out: ReactNode[] = []
  // order matters: code first so ** inside code is literal
  const re = /(``\s?.+?\s?``|`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\))/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const key = keyBase + k++
    if (m[1]) out.push(<code key={key} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[0.88em] text-ink">{m[1].startsWith('``') ? m[1].slice(2, -2).trim() : m[1].slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={key} className="font-semibold text-ink">{inline(m[2].slice(2, -2), key)}</strong>)
    else if (m[3]) out.push(<em key={key}>{inline(m[3].slice(1, -1), key)}</em>)
    else if (m[4]) {
      const label = m[4].slice(1, m[4].indexOf(']('))
      const href = m[5]
      const ext = href.startsWith('http')
      out.push(
        <a key={key} href={href} className="text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent" {...(ext ? { target: '_blank', rel: 'noreferrer' } : {})}>
          {label}
          {ext && <span aria-hidden className="ml-0.5 text-[0.8em]">↗</span>}
        </a>,
      )
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Inline({ text }: { text: string }) {
  return <>{inline(text)}</>
}

const isTableSep = (l: string | undefined) => !!l && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l)
const isTableStart = (lines: string[], i: number) => /^\s*\|/.test(lines[i]) && isTableSep(lines[i + 1])
/** Splits "| a | b \\| c |" into cells; "\\|" is a literal pipe. */
function cells(row: string): string[] {
  const t = row.trim().replace(/^\|/, '').replace(/\|$/, '')
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
}

export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  if (!text) return null
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let k = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    const fence = /^```(\w*)/.exec(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++])
      i++
      blocks.push(<div key={k++} className="my-3"><CodeBlock code={body.join('\n')} lang={fence[1] || 'go'} /></div>)
      continue
    }
    if (isTableStart(lines, i)) {
      const head = cells(lines[i])
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left') as 'left' | 'right' | 'center')
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]))
      blocks.push(
        <div key={k++} className="my-3 overflow-x-auto rounded-lg border border-line">
          <table className="w-full border-collapse text-[0.9rem]">
            <thead className="bg-surface-2">
              <tr>{head.map((h, j) => <th key={j} style={{ textAlign: align[j] ?? 'left' }} className="border-b border-line px-3 py-1.5 font-semibold text-ink">{inline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-line last:border-0">
                  {head.map((_, j) => <td key={j} style={{ textAlign: align[j] ?? 'left' }} className="px-3 py-1.5 align-top">{inline(r[j] ?? '')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    if (line.startsWith('### ')) {
      blocks.push(<h4 key={k++} className="mt-5 mb-1.5 text-[0.95rem] font-semibold text-ink">{inline(line.slice(4))}</h4>)
      i++
      continue
    }
    if (/^>\s?/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''))
      blocks.push(
        <aside key={k++} className="my-3 rounded-r-lg border-l-2 border-accent bg-accent-soft/50 px-4 py-2.5 text-[0.95rem] text-ink-2">
          {body.map((b, j) => <p key={j} className="my-0.5">{inline(b)}</p>)}
        </aside>,
      )
      continue
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line)
      const items: string[] = []
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, '')
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) item += ' ' + lines[i++].trim()
        items.push(item)
      }
      const L = ordered ? 'ol' : 'ul'
      blocks.push(
        <L key={k++} className={(ordered ? 'list-decimal' : 'list-disc') + ' my-2 space-y-1 pl-5 marker:text-ink-3'}>
          {items.map((it, j) => <li key={j}>{inline(it)}</li>)}
        </L>,
      )
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(```|### |>|\s*([-*]|\d+\.)\s+)/.test(lines[i]) && !isTableStart(lines, i)) para.push(lines[i++])
    blocks.push(<p key={k++} className="my-2.5">{inline(para.join(' '))}</p>)
  }
  return <div className={'leading-relaxed text-ink-2 ' + className}>{blocks.map((b, j) => <Fragment key={j}>{b}</Fragment>)}</div>
}
