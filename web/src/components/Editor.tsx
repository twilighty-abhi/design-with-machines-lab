import { lazy, Suspense } from 'react'
import type { EditorProps } from './CodeEditor.tsx'

// CodeMirror is a large dependency that only editors need, so it loads in its own chunk the
// first time an editor renders. Until then the code shows read-only, at the same size.
const CodeEditor = lazy(() => import('./CodeEditor.tsx'))

/** Go code editor (CodeMirror 6, loaded on demand). Mod-Enter triggers onRun. */
export function Editor(props: EditorProps) {
  const minHeight = props.minHeight ?? 160
  return (
    <Suspense fallback={
      <pre aria-label={(props.label ?? 'Go code editor') + ' (loading)'} aria-busy="true" style={{ minHeight: minHeight + 16 }}
        className="overflow-auto rounded-lg border border-line bg-surface py-2 pl-12 font-mono text-[13px] leading-[1.6] text-ink">{props.value}</pre>
    }>
      <CodeEditor {...props} />
    </Suspense>
  )
}
