import { useRef, useState } from 'react'
import type { Exercise } from '../types/content.ts'
import { Editor } from './Editor.tsx'
import { Markdown } from './Markdown.tsx'
import { RaceToggle, RealBadge, RunLocallyLink, RunOutput, useHealth } from './Playground.tsx'
import { normOutput, runGo, testGo, type RunResult } from '../lib/runner.ts'
import { STATIC_SITE } from '../lib/site.ts'
import { useProgress } from '../store/progress.ts'
import { CodeBlock } from './CodeBlock.tsx'

const kindLabel = { complete: 'Complete the code', challenge: 'Coding challenge', debug: 'Debugging' } as const
const diffColor = { easy: 'text-ok', medium: 'text-warn', hard: 'text-err' } as const

export function ExerciseCard({ ex, lessonId }: { ex: Exercise; lessonId: string }) {
  const key = `ex:${lessonId}:${ex.id}`
  const draft = useProgress((s) => s.drafts[key])
  const rec = useProgress((s) => s.lessons[lessonId]?.exercises[ex.id])
  const { saveDraft, recordExercise, revealSolution } = useProgress.getState()
  const [code, setCode] = useState(draft ?? ex.starter)
  const [result, setResult] = useState<RunResult>()
  const [verdict, setVerdict] = useState<boolean>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [hints, setHints] = useState(0)
  const [showSolution, setShowSolution] = useState(false)
  const health = useHealth()
  const raceRequired = ex.check.type === 'test' && !!ex.check.race
  const [raceOn, setRaceOn] = useState(false)
  const race = (raceRequired || raceOn) && !!health?.race
  const raceMissing = raceRequired && health !== undefined && !health?.race
  const t = useRef<number | undefined>(undefined)

  const onChange = (v: string) => {
    setCode(v)
    window.clearTimeout(t.current)
    t.current = window.setTimeout(() => saveDraft(key, v), 400)
  }

  const check = async () => {
    setBusy(true); setError(undefined)
    try {
      let r: RunResult, pass: boolean
      if (ex.check.type === 'output') {
        r = await runGo(code, undefined, undefined, race)
        pass = r.ok && normOutput(r.stdout) === normOutput(ex.check.expected)
      } else {
        r = await testGo(code, ex.check.testCode, undefined, race)
        pass = r.ok && (r.tests?.length ?? 0) > 0 && r.tests!.every((x) => x.passed)
      }
      setResult(r); setVerdict(pass)
      recordExercise(lessonId, ex.id, pass, code)
    } catch (e) {
      setError((e as Error).message); setResult(undefined); setVerdict(undefined)
    } finally { setBusy(false) }
  }

  // The website cannot grade an attempt, so the solution is not gated there.
  const attempted = STATIC_SITE || (rec?.attempts ?? 0) > 0

  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">
          <span>{kindLabel[ex.kind]}</span>
          <span aria-hidden>·</span>
          <span className={diffColor[ex.difficulty]}>{ex.difficulty}</span>
          {rec?.passed && <span className="rounded-full bg-ok/10 px-2 py-0.5 normal-case text-ok">✓ passed{rec.solutionRevealed ? ' (after viewing solution)' : ''}</span>}
        </div>
        <h4 className="text-lg font-semibold text-ink">{ex.title}</h4>
        <Markdown text={ex.prompt} className="mt-1 text-[0.9375rem]" />
        {ex.check.type === 'output' && (
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-[0.8125rem] font-medium text-accent-ink hover:underline">Expected output</summary>
            <pre className="mt-1 rounded-lg border border-line bg-surface-2/60 p-2 font-mono text-[0.8125rem] text-ink">{ex.check.expected}</pre>
          </details>
        )}
        {ex.check.type === 'test' && (
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-[0.8125rem] font-medium text-accent-ink hover:underline">Tests your code must pass{ex.check.race ? ' (run with go test -race)' : ''}</summary>
            <div className="mt-1"><CodeBlock code={ex.check.testCode} title="main_test.go" /></div>
          </details>
        )}
        {ex.expectedOutputDescription && <Markdown text={ex.expectedOutputDescription} className="text-sm" />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-2/50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <RealBadge health={health} />
          <RaceToggle health={health} on={raceOn} onChange={setRaceOn} locked={raceRequired} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => { onChange(ex.starter); setResult(undefined); setVerdict(undefined) }} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">Reset</button>
          {STATIC_SITE ? <RunLocallyLink /> : <button type="button" onClick={check} disabled={busy || raceMissing} title={raceMissing ? 'This exercise is graded with the race detector, which this runner does not offer.' : undefined} className="rounded-lg bg-accent px-4 py-1.5 text-[0.8125rem] font-semibold text-on-accent hover:bg-accent/90 disabled:opacity-60">
            {busy ? 'Checking…' : ex.check.type === 'test' ? 'Run tests ▸' : 'Check ▸'}
          </button>}
        </div>
      </div>
      <div className="p-2"><Editor value={code} onChange={onChange} onRun={STATIC_SITE ? undefined : check} errors={result?.phase === 'compile' ? result.compileErrors : undefined} label={`Exercise editor: ${ex.title}`} /></div>

      {(busy || result || error) && (
        <div className="border-t border-line">
          {verdict !== undefined && (
            <p className={'mx-3 mt-3 rounded-lg border px-3 py-2 text-[0.9375rem] font-semibold ' + (verdict ? 'border-ok/40 bg-ok/5 text-ok' : 'border-err/40 bg-err/5 text-err')} role="status">
              {verdict ? '✓ All checks passed — nice work.' : ex.check.type === 'test' ? '✗ Some tests failed.' : '✗ Output does not match yet.'}
            </p>
          )}
          {result?.tests && result.tests.length > 0 && (
            <ul className="px-3 pt-2 text-sm">
              {result.tests.map((tc) => (
                <li key={tc.name} className="py-0.5">
                  <span className={tc.passed ? 'text-ok' : 'text-err'}>{tc.passed ? '✓' : '✗'}</span> <span className="font-mono text-xs">{tc.name}</span>
                  {!tc.passed && tc.output && <pre className="ml-4 whitespace-pre-wrap font-mono text-xs text-ink-2">{tc.output.trim()}</pre>}
                </li>
              ))}
            </ul>
          )}
          <RunOutput result={result?.tests?.length ? { ...result, stdout: '' } : result} error={error} running={busy} expected={ex.check.type === 'output' ? ex.check.expected : undefined} />
        </div>
      )}

      <div className="flex flex-wrap items-start gap-2 border-t border-line px-3 py-2.5">
        {ex.hints.length > 0 && (
          <button type="button" disabled={hints >= ex.hints.length} onClick={() => setHints((h) => h + 1)} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.8125rem] font-medium text-ink-2 hover:border-ink-3/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40">
            {hints === 0 ? 'Show a hint' : hints < ex.hints.length ? 'Next hint' : 'No more hints'} ({hints}/{ex.hints.length})
          </button>
        )}
        <button
          type="button"
          disabled={!attempted}
          title={attempted ? 'Reveal the reference solution' : 'Make at least one attempt first'}
          onClick={() => { if (!showSolution) revealSolution(lessonId, ex.id); setShowSolution((v) => !v) }}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.8125rem] font-medium text-ink-2 hover:border-ink-3/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          {showSolution ? 'Hide solution' : attempted ? 'Show solution' : 'Solution unlocks after an attempt'}
        </button>
      </div>
      {hints > 0 && (
        <ol className="space-y-1.5 px-3 pb-3 text-sm">
          {ex.hints.slice(0, hints).map((h, i) => <li key={i} className="rounded-lg border border-accent/25 bg-accent-soft/40 px-3 py-2"><span className="mr-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-accent-ink">Hint {i + 1}</span><Markdown text={h} className="inline text-sm" /></li>)}
        </ol>
      )}
      {showSolution && (
        <div className="space-y-2 px-3 pb-3">
          <CodeBlock code={ex.solution} title="reference solution" />
          <button type="button" onClick={() => onChange(ex.solution)} className="text-[0.8125rem] font-medium text-accent-ink hover:underline">Load into editor</button>
        </div>
      )}
    </div>
  )
}
