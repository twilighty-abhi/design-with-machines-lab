import { useEffect, useRef } from 'react'
import { EditorView, basicSetup } from 'codemirror'
import { keymap } from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import { indentWithTab } from '@codemirror/commands'
import { go } from '@codemirror/lang-go'
import { HighlightStyle, syntaxHighlighting, indentUnit } from '@codemirror/language'
import { setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { tags as t } from '@lezer/highlight'
import type { CompileError } from '../lib/runner.ts'

const hl = HighlightStyle.define([
  { tag: t.keyword, class: 'tok-kw' },
  { tag: [t.string, t.special(t.string), t.character], class: 'tok-str' },
  { tag: [t.number, t.bool, t.null], class: 'tok-num' },
  { tag: [t.comment, t.lineComment, t.blockComment], class: 'tok-com' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], class: 'tok-fn' },
  { tag: [t.typeName, t.standard(t.typeName)], class: 'tok-type' },
])

const theme = EditorView.theme({
  '&': { fontSize: '13px', backgroundColor: 'var(--surface)', color: 'var(--ink)' },
  '.cm-content': { fontFamily: 'var(--font-mono)', caretColor: 'var(--accent)', padding: '8px 0' },
  '.cm-gutters': { backgroundColor: 'var(--surface-2)', color: 'var(--ink-3)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent-soft) 45%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--accent-soft)', color: 'var(--ink)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-soft) !important' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink)' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
  '.cm-matchingBracket': { backgroundColor: 'var(--accent-soft)', outline: 'none' },
})

export type EditorProps = {
  value: string
  onChange: (v: string) => void
  onRun?: () => void
  errors?: CompileError[]
  label?: string
  minHeight?: number
  readOnly?: boolean
}

/**
 * CodeMirror 6 Go editor. Tab indents (Esc then Tab moves focus — CodeMirror's
 * standard escape hatch), Mod-Enter triggers onRun. Import ./Editor.tsx instead:
 * it loads this module (and CodeMirror) lazily.
 */
export default function CodeEditor({
  value,
  onChange,
  onRun,
  errors,
  label = 'Go code editor',
  minHeight = 160,
  readOnly,
}: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const onRunRef = useRef(onRun)
  onChangeRef.current = onChange
  onRunRef.current = onRun
  const ro = useRef(new Compartment())

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          go(),
          indentUnit.of('\t'),
          EditorState.tabSize.of(4),
          syntaxHighlighting(hl),
          theme,
          keymap.of([{ key: 'Mod-Enter', run: () => { onRunRef.current?.(); return true } }, indentWithTab]),
          ro.current.of(EditorState.readOnly.of(!!readOnly)),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.theme({ '.cm-content, .cm-gutter': { minHeight: minHeight + 'px' } }),
          EditorView.updateListener.of((u) => { if (u.docChanged) onChangeRef.current(u.state.doc.toString()) }),
        ],
      }),
    })
    view.current = v
    return () => v.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // external value changes (reset, load solution)
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure(EditorState.readOnly.of(!!readOnly)) })
  }, [readOnly])

  useEffect(() => {
    const v = view.current
    if (!v) return
    const doc = v.state.doc
    const diags: Diagnostic[] = (errors ?? [])
      .filter((e) => e.line >= 1 && e.line <= doc.lines)
      .map((e) => {
        const line = doc.line(e.line)
        const from = Math.min(line.from + Math.max(0, e.col - 1), line.to)
        return { from, to: Math.max(from, line.to), severity: 'error', message: e.msg }
      })
    v.dispatch(setDiagnostics(v.state, diags))
  }, [errors])

  // CodeMirror's own focus outline is off (it would be clipped); the frame shows focus instead
  return <div ref={host} className="overflow-hidden rounded-lg border border-line transition-colors focus-within:border-accent focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent/40" />
}
