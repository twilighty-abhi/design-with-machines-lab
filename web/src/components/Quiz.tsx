import { useState } from 'react'
import type { Question } from '../types/content.ts'
import { CodeBlock } from './CodeBlock.tsx'
import { Inline, Markdown } from './Markdown.tsx'
import { normOutput, runGo, type RunResult } from '../lib/runner.ts'
import { RunOutput } from './Playground.tsx'

type Status = { correct: boolean; attempts: number } | undefined

const kindLabel = { mcq: 'Concept check', predict: 'Predict the output', findbug: 'Find the bug' } as const

function Feedback({ correct, explanation, show }: { correct: boolean; explanation: string; show: boolean }) {
  return (
    <div className={'mt-3 rounded-lg border px-3 py-2 text-sm ' + (correct ? 'border-ok/40 bg-ok/5' : 'border-err/40 bg-err/5')} role="status">
      <p className={'font-semibold ' + (correct ? 'text-ok' : 'text-err')}>{correct ? '✓ Correct' : '✗ Not quite — try again'}</p>
      {show && <Markdown text={explanation} className="text-sm" />}
    </div>
  )
}

function McqView({ q, status, onAnswer }: { q: Extract<Question, { kind: 'mcq' }>; status: Status; onAnswer: (c: boolean) => void }) {
  const [sel, setSel] = useState<number>()
  const [checked, setChecked] = useState<number>()
  const correct = checked !== undefined && checked === q.answer
  return (
    <div>
      {q.code && <div className="my-2"><CodeBlock code={q.code} /></div>}
      <fieldset className="mt-2 space-y-1.5">
        <legend className="sr-only">Options</legend>
        {q.options.map((o, i) => {
          const state = checked === i ? (i === q.answer ? 'border-ok bg-ok/5' : 'border-err bg-err/5') : sel === i ? 'border-accent bg-accent-soft/40' : 'border-line hover:bg-surface-2'
          return (
            <label key={i} className={'flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm text-ink-2 ' + state}>
              <input type="radio" name={q.prompt} checked={sel === i} onChange={() => setSel(i)} className="mt-1 accent-[var(--accent)]" />
              <span><Inline text={o} /></span>
            </label>
          )
        })}
      </fieldset>
      <button type="button" disabled={sel === undefined || correct} onClick={() => { setChecked(sel); onAnswer(sel === q.answer) }} className="mt-3 rounded-md bg-ink px-3 py-1.5 text-xs font-semibold text-bg disabled:opacity-40">
        Check
      </button>
      {checked !== undefined && <Feedback correct={correct} explanation={q.explanation} show={correct || (status?.attempts ?? 0) >= 2} />}
    </div>
  )
}

function PredictView({ q, status, onAnswer }: { q: Extract<Question, { kind: 'predict' }>; status: Status; onAnswer: (c: boolean) => void }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<boolean>()
  const [revealed, setRevealed] = useState(false)
  const [run, setRun] = useState<{ r?: RunResult; err?: string; busy?: boolean }>({})
  const attempts = status?.attempts ?? 0
  return (
    <div>
      <div className="my-2"><CodeBlock code={q.code} /></div>
      <label className="block text-xs font-medium text-ink-3">
        What does it print? (exact output, one line per line)
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(8, Math.max(2, q.answer.split('\n').length))} spellCheck={false} className="mt-1 w-full rounded-lg border border-line bg-surface-2/60 p-2 font-mono text-[13px] text-ink" />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={!text.trim() || result === true} onClick={() => { const c = normOutput(text) === normOutput(q.answer); setResult(c); onAnswer(c) }} className="rounded-md bg-ink px-3 py-1.5 text-xs font-semibold text-bg disabled:opacity-40">Check</button>
        {attempts >= 1 && result !== true && !revealed && <button type="button" onClick={() => setRevealed(true)} className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:bg-surface-2">Show answer</button>}
        {(result === true || revealed) && (
          <button type="button" onClick={async () => { setRun({ busy: true }); try { setRun({ r: await runGo(q.code) }) } catch (e) { setRun({ err: (e as Error).message }) } }} className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:bg-surface-2">Run it for real ▸</button>
        )}
      </div>
      {result !== undefined && <Feedback correct={result} explanation={q.explanation} show={result || revealed} />}
      {revealed && result !== true && (
        <div className="mt-2"><p className="mb-1 text-xs text-ink-3">Expected output</p><pre className="rounded-lg border border-line bg-surface-2/60 p-2 font-mono text-[13px] text-ink">{q.answer}</pre><Markdown text={q.explanation} className="text-sm" /></div>
      )}
      {(run.busy || run.r || run.err) && <div className="mt-2 rounded-lg border border-line"><RunOutput result={run.r} error={run.err} running={run.busy} expected={q.answer} /></div>}
    </div>
  )
}

function FindBugView({ q, status, onAnswer }: { q: Extract<Question, { kind: 'findbug' }>; status: Status; onAnswer: (c: boolean) => void }) {
  const [picks, setPicks] = useState<Record<number, 'correct' | 'wrong'>>({})
  const solved = Object.values(picks).includes('correct')
  return (
    <div>
      <p className="mb-1 text-xs text-ink-3">Click the line that contains the bug.</p>
      <CodeBlock code={q.code} lineState={picks} onLineClick={(n) => { if (solved) return; const c = q.bugLines.includes(n); setPicks((p) => ({ ...p, [n]: c ? 'correct' : 'wrong' })); onAnswer(c) }} />
      {Object.keys(picks).length > 0 && <Feedback correct={solved} explanation={q.explanation} show={solved || (status?.attempts ?? 0) >= 2} />}
    </div>
  )
}

export function QuestionCard({ q, index, status, onAnswer }: { q: Question; index: number; status: Status; onAnswer: (correct: boolean) => void }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="mb-1 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-ink-3">
        <span>{index + 1} · {kindLabel[q.kind]}</span>
        {status && <span className={status.correct ? 'text-ok' : 'text-ink-3'}>{status.correct ? '✓ solved' : `${status.attempts} attempt${status.attempts === 1 ? '' : 's'}`}</span>}
      </div>
      <Markdown text={q.prompt} className="text-[0.95rem] text-ink" />
      {q.kind === 'mcq' && <McqView q={q} status={status} onAnswer={onAnswer} />}
      {q.kind === 'predict' && <PredictView q={q} status={status} onAnswer={onAnswer} />}
      {q.kind === 'findbug' && <FindBugView q={q} status={status} onAnswer={onAnswer} />}
    </div>
  )
}

export function Quiz({ questions, statuses, onAnswer }: { questions: Question[]; statuses: Record<number, Status>; onAnswer: (index: number, correct: boolean) => void }) {
  return (
    <div className="space-y-3">
      {questions.map((q, i) => <QuestionCard key={i} q={q} index={i} status={statuses[i]} onAnswer={(c) => onAnswer(i, c)} />)}
    </div>
  )
}
