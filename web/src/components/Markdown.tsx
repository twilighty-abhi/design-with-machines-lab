/**
 * Renderer for the content Md subset (see src/types/content.ts). No HTML is
 * ever injected: everything becomes React elements.
 */
import { Fragment, type ReactNode } from 'react'
import { CodeBlock } from './CodeBlock.tsx'
import { withBase } from '../lib/site.ts'
import { Callout, type CalloutTone } from './ui.tsx'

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
    if (m[1]) out.push(<code key={key}>{m[1].startsWith('``') ? m[1].slice(2, -2).trim() : m[1].slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={key}>{inline(m[2].slice(2, -2), key)}</strong>)
    else if (m[3]) out.push(<em key={key}>{inline(m[3].slice(1, -1), key)}</em>)
    else if (m[4]) {
      const label = m[4].slice(1, m[4].indexOf(']('))
      const href = m[5]
      const ext = href.startsWith('http')
      out.push(
        <a key={key} href={ext ? href : withBase(href)} {...(ext ? { target: '_blank', rel: 'noreferrer' } : {})}>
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

/** A quote that opens with one of these words (bold or not) becomes a labelled callout. */
const CALLOUTS: [re: RegExp, tone: CalloutTone][] = [
  [/^(key idea|key point|remember|rule of thumb|takeaway|in short)\b/i, 'key'],
  [/^(tip|hint|best practice|pro tip)\b/i, 'tip'],
  [/^(warning|watch out|caution|careful|gotcha|pitfall|common mistake)\b/i, 'warn'],
  [/^(danger|never|do not|don't)\b/i, 'danger'],
  [/^(note|aside|fyi|detail|history|why)\b/i, 'note'],
]
function calloutOf(first: string): { tone: CalloutTone; title?: string; rest: string } {
  const m = /^\*\*([^*]+?)[:.]?\*\*[:.]?\s*(.*)$/.exec(first)
  const lead = m ? m[1] : first
  for (const [re, tone] of CALLOUTS) if (re.test(lead)) return m ? { tone, title: m[1], rest: m[2] } : { tone, rest: first }
  return { tone: 'key', rest: first }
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
      blocks.push(<div key={k++} className="my-4"><CodeBlock code={body.join('\n')} lang={fence[1] || 'go'} /></div>)
      continue
    }
    if (isTableStart(lines, i)) {
      const head = cells(lines[i])
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left') as 'left' | 'right' | 'center')
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]))
      blocks.push(
        <div key={k++} className="my-4 overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full border-collapse text-[0.9em] leading-snug">
            <thead className="bg-surface-2/70">
              <tr>{head.map((h, j) => <th key={j} style={{ textAlign: align[j] ?? 'left' }} className="border-b border-line px-3.5 py-2 text-[0.92em] font-semibold text-ink">{inline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-line/70 last:border-0 even:bg-surface-2/30">
                  {head.map((_, j) => <td key={j} style={{ textAlign: align[j] ?? 'left' }} className={'px-3.5 py-2 align-top ' + (j === 0 ? 'font-medium text-ink' : '')}>{inline(r[j] ?? '')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    if (line.startsWith('### ')) {
      blocks.push(<h4 key={k++}>{inline(line.slice(4))}</h4>)
      i++
      continue
    }
    if (/^>\s?/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''))
      const c = calloutOf(body[0] ?? '')
      const paras = [c.rest, ...body.slice(1)].filter((b) => b.trim())
      blocks.push(
        <Callout key={k++} tone={c.tone} title={c.title} className="my-4 text-[0.96em]">
          {paras.map((b, j) => <p key={j} className="my-1">{inline(b)}</p>)}
        </Callout>,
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
        <L key={k++}>
          {items.map((it, j) => <li key={j}>{inline(it)}</li>)}
        </L>,
      )
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(```|### |>|\s*([-*]|\d+\.)\s+)/.test(lines[i]) && !isTableStart(lines, i)) para.push(lines[i++])
    blocks.push(<p key={k++}>{inline(para.join(' '))}</p>)
  }
  return <div className={'md ' + className}>{blocks.map((b, j) => <Fragment key={j}>{b}</Fragment>)}</div>
}
