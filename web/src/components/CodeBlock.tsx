import { useState } from 'react'
import { highlightGo } from '../lib/highlight.tsx'

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200) })}
      className="rounded px-1.5 py-0.5 text-[11px] text-ink-3 hover:bg-surface-2 hover:text-ink"
      aria-label="Copy code"
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  )
}

/**
 * Static, highlighted code. `lang` other than go is shown unhighlighted.
 * `mark` = 1-based lines to emphasize; `onLineClick` makes lines selectable (find-the-bug).
 */
export function CodeBlock({
  code,
  lang = 'go',
  mark,
  title,
  onLineClick,
  lineState,
  compact,
}: {
  code: string
  lang?: string
  mark?: number[]
  title?: string
  onLineClick?: (line: number) => void
  lineState?: Record<number, 'selected' | 'correct' | 'wrong'>
  compact?: boolean
}) {
  const lines = lang === 'go' ? highlightGo(code) : code.split('\n')
  const marks = new Set(mark ?? [])
  return (
    <div className="not-prose overflow-hidden rounded-lg border border-line bg-surface-2/50">
      {(title || !onLineClick) && (
        <div className="flex items-center justify-between border-b border-line/70 px-3 py-1">
          <span className="font-mono text-[11px] text-ink-3">{title ?? (lang === 'go' ? 'go' : lang)}</span>
          <CopyButton text={code} />
        </div>
      )}
      <pre className={'overflow-x-auto font-mono text-[13px] leading-6 ' + (compact ? 'py-1' : 'py-2')} role={onLineClick ? 'listbox' : undefined} aria-label={onLineClick ? 'Code lines: choose the buggy line' : undefined}>
        {lines.map((l, i) => {
          const n = i + 1
          const st = lineState?.[n]
          const cls =
            st === 'correct' ? 'bg-ok/15' : st === 'wrong' ? 'bg-err/15' : st === 'selected' ? 'bg-accent-soft' : marks.has(n) ? 'bg-accent-soft/70' : ''
          const inner = (
            <>
              <span aria-hidden className="inline-block w-9 shrink-0 select-none pr-3 text-right text-ink-3/70">{n}</span>
              <span className="whitespace-pre">{l}</span>
              {st === 'correct' && <span className="ml-3 text-xs text-ok">✓ bug here</span>}
              {st === 'wrong' && <span className="ml-3 text-xs text-err">✗ not this one</span>}
            </>
          )
          return onLineClick ? (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={st === 'selected'}
              onClick={() => onLineClick(n)}
              className={'flex w-full px-2 text-left hover:bg-surface-2 ' + cls}
            >
              {inner}
            </button>
          ) : (
            <div key={i} className={'flex px-2 ' + cls}>{inner}</div>
          )
        })}
      </pre>
    </div>
  )
}
