import { useState } from 'react'
import type { Question } from '../types/content.ts'
import { CodeBlock } from './CodeBlock.tsx'
import { Inline, Markdown } from './Markdown.tsx'
import { normOutput, runGo, type RunResult } from '../lib/runner.ts'
import { RunOutput } from './Playground.tsx'
import { Icon } from './icons.tsx'
import { buttonClass } from './ui.tsx'

type Status = { correct: boolean; attempts: number } | undefined

const kindLabel = { mcq: 'Concept check', predict: 'Predict the output', findbug: 'Find the bug' } as const

function Feedback({ correct, explanation, show }: { correct: boolean; explanation: string; show: boolean }) {
  return (
    <div className={'mt-3 rounded-xl border px-4 py-3 ' + (correct ? 'border-ok/40 bg-ok/5' : 'border-err/40 bg-err/5')} role="status">
      <p className={'flex items-center gap-1.5 text-sm font-semibold ' + (correct ? 'text-ok' : 'text-err')}><Icon name={correct ? 'check' : 'x'} size={16} className="[stroke-width:2.5]" />{correct ? 'Correct' : 'Not quite — try again'}</p>
      {show ? (
        <div className="mt-1.5"><p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">Why</p><Markdown text={explanation} className="text-[0.9375rem]" /></div>
      ) : (
        !correct && <p className="mt-1 text-xs text-ink-3">Have another look. The explanation appears after your second try.</p>
      )}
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
      <fieldset className="mt-3 space-y-2">
        <legend className="sr-only">Options</legend>
        {q.options.map((o, i) => {
          const isChecked = checked === i
          const state = isChecked ? (i === q.answer ? 'border-ok bg-ok/5' : 'border-err bg-err/5') : sel === i ? 'border-accent bg-accent-soft/50' : 'border-line bg-surface hover:border-ink-3/50'
          const badge = isChecked ? (i === q.answer ? 'border-ok bg-ok text-on-accent' : 'border-err bg-err text-on-accent') : sel === i ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface-2 text-ink-2'
          return (
            <label key={i} className={'md flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 text-[0.9375rem] leading-normal transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ' + state}>
              <input type="radio" name={q.prompt} checked={sel === i} onChange={() => setSel(i)} disabled={correct} className="sr-only" />
              <span aria-hidden className={'mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold ' + badge}>{isChecked ? (i === q.answer ? '✓' : '✗') : String.fromCharCode(65 + i)}</span>
              <span className="min-w-0 pt-px"><Inline text={o} /></span>
            </label>
          )
        })}
      </fieldset>
      <button type="button" disabled={sel === undefined || correct} onClick={() => { setChecked(sel); onAnswer(sel === q.answer) }} className={buttonClass('primary', 'sm') + ' mt-3'}>
        {checked !== undefined && !correct ? 'Check again' : 'Check answer'}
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
      <label className="block text-sm font-medium text-ink-2">
        What does it print? <span className="font-normal text-ink-3">Type the exact output, one line per line.</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(8, Math.max(2, q.answer.split('\n').length))} spellCheck={false} placeholder="your prediction" className="mt-1.5 w-full rounded-xl border border-line bg-surface-2/50 p-3 font-mono text-[0.8125rem] font-normal text-ink placeholder:text-ink-3/70 focus:border-accent focus:outline-none" />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={!text.trim() || result === true} onClick={() => { const c = normOutput(text) === normOutput(q.answer); setResult(c); onAnswer(c) }} className={buttonClass('primary', 'sm')}>Check answer</button>
        {attempts >= 1 && result !== true && !revealed && <button type="button" onClick={() => setRevealed(true)} className={buttonClass('ghost', 'sm')}>Show answer</button>}
        {(result === true || revealed) && (
          <button type="button" onClick={async () => { setRun({ busy: true }); try { setRun({ r: await runGo(q.code) }) } catch (e) { setRun({ err: (e as Error).message }) } }} className={buttonClass('ghost', 'sm')}>Run it for real ▸</button>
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
      <p className="mb-2 text-sm text-ink-3">Click the line that contains the bug.</p>
      <CodeBlock code={q.code} lineState={picks} onLineClick={(n) => { if (solved) return; const c = q.bugLines.includes(n); setPicks((p) => ({ ...p, [n]: c ? 'correct' : 'wrong' })); onAnswer(c) }} />
      {Object.keys(picks).length > 0 && <Feedback correct={solved} explanation={q.explanation} show={solved || (status?.attempts ?? 0) >= 2} />}
    </div>
  )
}

export function QuestionCard({ q, index, status, onAnswer }: { q: Question; index: number; status: Status; onAnswer: (correct: boolean) => void }) {
  return (
    <div id={`q${index + 1}`} className={'card scroll-mt-16 p-5 ' + (status?.correct ? 'border-ok/40' : '')}>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">
        <span className="flex items-center gap-2">
          <span className={'flex h-6 w-6 items-center justify-center rounded-full text-xs ' + (status?.correct ? 'bg-ok text-on-accent' : 'bg-surface-2 text-ink-2')}>{status?.correct ? <Icon name="check" size={13} className="[stroke-width:3]" /> : index + 1}</span>
          {kindLabel[q.kind]}
        </span>
        {status && <span className={'normal-case tracking-normal ' + (status.correct ? 'text-ok' : 'text-ink-3')}>{status.correct ? (status.attempts === 1 ? 'Solved first try' : `Solved in ${status.attempts} tries`) : `${status.attempts} attempt${status.attempts === 1 ? '' : 's'}`}</span>}
      </div>
      <Markdown text={q.prompt} className="font-medium text-ink" />
      {q.kind === 'mcq' && <McqView q={q} status={status} onAnswer={onAnswer} />}
      {q.kind === 'predict' && <PredictView q={q} status={status} onAnswer={onAnswer} />}
      {q.kind === 'findbug' && <FindBugView q={q} status={status} onAnswer={onAnswer} />}
    </div>
  )
}

export function Quiz({ questions, statuses, onAnswer }: { questions: Question[]; statuses: Record<number, Status>; onAnswer: (index: number, correct: boolean) => void }) {
  const solved = questions.filter((_, i) => statuses[i]?.correct).length
  const firstOpen = questions.findIndex((_, i) => !statuses[i]?.correct)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-surface-2/60 px-4 py-2.5 text-sm">
        <span className="font-medium text-ink"><span className="tabular-nums">{solved}</span> of <span className="tabular-nums">{questions.length}</span> solved</span>
        <ol className="flex items-center gap-1.5" aria-label="Questions">
          {questions.map((_, i) => {
            const st = statuses[i]
            const label = `Question ${i + 1}: ${st?.correct ? 'solved' : st ? 'attempted' : 'not answered yet'}`
            return (
              <li key={i}>
                <a href={`#q${i + 1}`} title={label} aria-label={label} className={'flex h-6 w-6 items-center justify-center rounded-full border text-[0.6875rem] font-semibold tabular-nums ' + (st?.correct ? 'border-ok bg-ok text-on-accent' : st ? 'border-warn text-warn' : 'border-line bg-surface text-ink-3 hover:border-ink-3')}>
                  {st?.correct ? <Icon name="check" size={12} className="[stroke-width:3]" /> : i + 1}
                </a>
              </li>
            )
          })}
        </ol>
        {firstOpen >= 0 ? (
          solved > 0 && <a href={`#q${firstOpen + 1}`} className="ml-auto text-sm font-medium text-accent-ink hover:underline">Next unanswered ↓</a>
        ) : (
          <span className="ml-auto font-medium text-ok">All solved</span>
        )}
      </div>
      {questions.map((q, i) => <QuestionCard key={i} q={q} index={i} status={statuses[i]} onAnswer={(c) => onAnswer(i, c)} />)}
    </div>
  )
}
