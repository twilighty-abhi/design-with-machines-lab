/** "+ added / − removed / ~ changed" lines, each with a glyph, a hidden word and a tint. */
import { Inline } from '../../components/Markdown.tsx'
import { cx } from '../../components/ui.tsx'

export function ChangeList({ lines, title = 'What changed' }: { lines: string[]; title?: string }) {
  if (!lines.length) return null
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-[0.07em] text-ink-3">{title}</h3>
      <ul className="mt-1.5 space-y-1">
        {lines.map((c) => {
          const m = /^([+~−-])\s*(.*)$/.exec(c)
          const sign = m?.[1] ?? '~'
          const text = m ? m[2] : c
          const k = sign === '+' ? { g: '+', cls: 'border-ok/40 bg-ok/10 text-ok', sr: 'Added' } : sign === '~' ? { g: '~', cls: 'border-warn/40 bg-warn/10 text-warn', sr: 'Changed' } : { g: '−', cls: 'border-err/40 bg-err/10 text-err', sr: 'Removed' }
          return (
            <li key={c} className="flex items-start gap-2 text-sm text-ink-2">
              <span aria-hidden className={cx('mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-xs font-bold', k.cls)}>{k.g}</span>
              <span className="sr-only">{k.sr}:</span>
              <span className="min-w-0"><Inline text={text} /></span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
