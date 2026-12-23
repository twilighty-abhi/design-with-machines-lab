import { useState } from 'react'
import { highlightGo } from '../lib/highlight.tsx'
import { Icon } from './icons.tsx'
import { usePrefs } from './prefs.ts'

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200) })}
      className={'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs hover:bg-surface-2 hover:text-ink ' + (done ? 'text-ok' : 'text-ink-3')}
      aria-label="Copy code"
    >
      <Icon name={done ? 'check' : 'copy'} size={13} />{done ? 'Copied' : 'Copy'}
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
  const wrap = usePrefs((p) => p.wrapCode)
  const setWrap = usePrefs((p) => p.setWrapCode)
  const dim = marks.size > 0
  const numW = lines.length > 99 ? 'w-11' : 'w-9'
  return (
    <div className="not-prose overflow-hidden rounded-xl border border-line bg-surface text-left shadow-card">
      {(title || !onLineClick) && (
        <div className="flex items-center justify-between gap-2 border-b border-line/70 bg-surface-2/50 py-1 pl-3.5 pr-1.5">
          <span className="truncate font-mono text-xs text-ink-3">{title ?? (lang === 'go' ? 'Go' : lang)}</span>
          <span className="flex shrink-0 items-center">
            {!compact && (
              <button type="button" onClick={() => setWrap(!wrap)} aria-pressed={wrap} title="Wrap long lines" aria-label="Wrap long lines" className={'rounded-md p-1 hover:bg-surface-2 hover:text-ink ' + (wrap ? 'text-accent-ink' : 'text-ink-3')}><Icon name="wrap" size={14} /></button>
            )}
            <CopyButton text={code} />
          </span>
        </div>
      )}
      <pre className={'overflow-x-auto font-mono text-[0.8125rem] leading-[1.7] [font-variant-ligatures:none] ' + (compact ? 'py-1.5' : 'py-2.5')} role={onLineClick ? 'listbox' : undefined} aria-label={onLineClick ? 'Code lines: choose the buggy line' : undefined}>
        {lines.map((l, i) => {
          const n = i + 1
          const st = lineState?.[n]
          // a marked line gets a bar on its left as well as a tint, so the cue is not colour alone
          const cls =
            st === 'correct' ? 'bg-ok/15 shadow-[inset_3px_0_0_var(--ok)]' : st === 'wrong' ? 'bg-err/15 shadow-[inset_3px_0_0_var(--err)]' : st === 'selected' ? 'bg-accent-soft' : marks.has(n) ? 'bg-accent-soft/80 shadow-[inset_3px_0_0_var(--accent)]' : dim ? 'opacity-55' : ''
          const inner = (
            <>
              <span aria-hidden className={'inline-block shrink-0 select-none pr-3 text-right tabular-nums text-ink-3/60 ' + numW}>{n}</span>
              <span className={wrap ? 'min-w-0 whitespace-pre-wrap break-words' : 'whitespace-pre'}>{l}</span>
              {st === 'correct' && <span className="ml-3 shrink-0 font-sans text-xs font-medium text-ok">✓ bug here</span>}
              {st === 'wrong' && <span className="ml-3 shrink-0 font-sans text-xs font-medium text-err">✗ not this one</span>}
            </>
          )
          return onLineClick ? (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={st === 'selected'}
              onClick={() => onLineClick(n)}
              className={'flex w-full cursor-pointer px-2 text-left hover:bg-surface-2 ' + cls}
            >
              {inner}
            </button>
          ) : (
            <div key={i} className={'flex px-2 transition-opacity ' + cls}>{inner}</div>
          )
        })}
      </pre>
    </div>
  )
}
