import { useEffect, useRef, useState } from 'react'
import { Editor } from './Editor.tsx'
import { formatGo, normOutput, raceReported, runGo, runnerHealth, RunnerUnavailable, type Health, type RunResult } from '../lib/runner.ts'
import { INSTALL_URL, STATIC_SITE } from '../lib/site.ts'
import { dayKey, useProgress } from '../store/progress.ts'

/** Replaces the Run and Check buttons on the website, where there is no Go runner. */
export function RunLocallyLink() {
  return (
    <a href={INSTALL_URL} target="_blank" rel="noreferrer" title="The website cannot run Go code. Install Design with Machines Lab on your machine to run and check it." className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.8125rem] font-medium text-accent-ink hover:border-accent">
      Install to run code ↗
    </a>
  )
}

export function RealBadge({ health }: { health: Health | null | undefined }) {
  if (health === undefined || STATIC_SITE) return null
  return health?.ok ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-ok/40 px-2 py-0.5 text-xs font-medium text-ok" title="Compiled and executed by the real Go toolchain in an isolated sandbox (no network, limited CPU/memory/time).">
      <span aria-hidden>●</span> Runs real Go · {health.go}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-err/40 px-2 py-0.5 text-xs font-medium text-err" title="The local Go runner is not reachable. Start it with scripts/start.sh.">
      <span aria-hidden>○</span> Runner offline
    </span>
  )
}

/**
 * "Race detector" switch, shown only when the runner supports race mode. `locked` keeps it on
 * (content that is graded under -race). If race is wanted but unavailable, says so instead.
 */
export function RaceToggle({ health, on, onChange, locked }: { health: Health | null | undefined; on: boolean; onChange: (v: boolean) => void; locked?: boolean }) {
  if (!health?.ok) return null
  if (!health.race) {
    return locked || on ? (
      <span className="text-xs text-warn" title={health.raceError}>Needs the race detector, which this runner does not offer{health.raceError ? ` (${health.raceError})` : ''}</span>
    ) : null
  }
  return (
    <label
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
      title={locked ? 'Graded with go test -race: a data race fails the check.' : 'Build with -race (CGO_ENABLED=1). A detected data race prints a report and exits with status 66.'}
    >
      <input type="checkbox" checked={on || !!locked} disabled={locked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--accent)]" />
      Race detector
    </label>
  )
}

export function useHealth() {
  const [h, setH] = useState<Health | null | undefined>(undefined)
  useEffect(() => { runnerHealth().then(setH) }, [])
  return h
}

export function RunOutput({ result, error, running, expected, expectRace }: { result?: RunResult; error?: string; running?: boolean; expected?: string; expectRace?: boolean }) {
  if (running) return <div className="flex items-center gap-2 px-3 py-3 font-mono text-xs text-ink-3" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" />Compiling and running…</div>
  if (error) return <div className="px-3 py-3 text-sm text-err" role="alert">{error}</div>
  if (!result) return <div className="px-3 py-3 text-xs text-ink-3">Output appears here. Press Run or Ctrl/⌘+Enter.</div>
  const compileFailed = result.phase === 'compile' && !result.ok
  const matches = expected !== undefined && !compileFailed ? normOutput(result.stdout) === normOutput(expected) : undefined
  const raced = !compileFailed && raceReported(result)
  return (
    <div className="text-sm" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 text-xs text-ink-3">
        <span className={compileFailed || !result.ok ? 'text-err' : 'text-ok'}>
          {compileFailed ? '✗ build failed' : result.timedOut ? '✗ timed out' : result.ok ? '✓ exited 0' : raced ? '✗ data race detected (exit status 66)' : `✗ exit status ${result.exitCode}`}
        </span>
        {expectRace && !compileFailed && <span className={raced ? 'text-ok' : 'text-warn'}>{raced ? '✓ race reported, as expected' : '≠ expected a race report (is the race detector on?)'}</span>}
        <span>{result.durationMs} ms</span>
        {matches !== undefined && <span className={matches ? 'text-ok' : 'text-warn'}>{matches ? '✓ matches expected output' : '≠ differs from expected output'}</span>}
      </div>
      {compileFailed && result.compileErrors.length > 0 && (
        <ul className="space-y-0.5 px-3 py-2 font-mono text-xs text-err">
          {result.compileErrors.map((e, i) => <li key={i}>./main.go:{e.line}:{e.col}: {e.msg}</li>)}
        </ul>
      )}
      {result.stdout && <pre className="max-h-72 overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-[0.8125rem] text-ink">{result.stdout}{result.stdoutTruncated && '\n… output truncated'}</pre>}
      {result.stderr && !(compileFailed && result.compileErrors.length) && <pre className="max-h-60 overflow-auto whitespace-pre-wrap border-t border-line px-3 py-2 font-mono text-xs text-err">{result.stderr}</pre>}
      {!result.stdout && !result.stderr && !compileFailed && <div className="px-3 py-2 text-xs text-ink-3">(no output)</div>}
    </div>
  )
}

/** Editable, runnable Go program backed by the real sandboxed runner. Drafts autosave per draftKey. */
export function Playground({ initialCode, draftKey, expectedOutput, title = 'main.go', race: raceDefault, expectRace }: { initialCode: string; draftKey: string; expectedOutput?: string; title?: string; race?: boolean; expectRace?: boolean }) {
  const draft = useProgress((s) => s.drafts[draftKey])
  const saveDraft = useProgress((s) => s.saveDraft)
  const clearDraft = useProgress((s) => s.clearDraft)
  const [code, setCode] = useState(draft ?? initialCode)
  const [result, setResult] = useState<RunResult>()
  const [error, setError] = useState<string>()
  const [running, setRunning] = useState(false)
  const [stdin, setStdin] = useState('')
  const [showStdin, setShowStdin] = useState(false)
  const health = useHealth()
  const [raceOn, setRaceOn] = useState(!!raceDefault)
  const race = raceOn && !!health?.race
  const abort = useRef<AbortController | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  // leaving the page cancels a run still in flight (its result would land nowhere)
  useEffect(() => () => abort.current?.abort(), [])

  const onChange = (v: string) => {
    setCode(v)
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => (v === initialCode ? clearDraft(draftKey) : saveDraft(draftKey, v)), 400)
  }
  const run = async () => {
    abort.current?.abort()
    const ac = new AbortController()
    abort.current = ac
    setRunning(true); setError(undefined)
    try {
      setResult(await runGo(code, stdin || undefined, ac.signal, race))
      useProgress.setState((s) => ({ activeDays: { ...s.activeDays, [dayKey()]: true } }))
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { setResult(undefined); setError((e as Error).message) }
    } finally {
      if (abort.current === ac) setRunning(false)
    }
  }
  const format = async () => {
    try {
      const r = await formatGo(code)
      if (r.error) setError('gofmt: ' + r.error)
      else onChange(r.code)
    } catch (e) {
      setError(e instanceof RunnerUnavailable ? e.message : 'Format failed: ' + (e as Error).message)
    }
  }
  const reset = () => { onChange(initialCode); setResult(undefined); setError(undefined) }

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-ink-3">{title}</span>
          {draft !== undefined && draft !== initialCode && <span className="text-xs text-ink-3">· edited (saved)</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <RealBadge health={health} />
          <RaceToggle health={health} on={raceOn} onChange={setRaceOn} />
          {!STATIC_SITE && <button type="button" onClick={() => setShowStdin((v) => !v)} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink" aria-expanded={showStdin}>stdin</button>}
          {!STATIC_SITE && <button type="button" onClick={format} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">Format</button>}
          <button type="button" onClick={reset} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">Reset</button>
          {STATIC_SITE ? <RunLocallyLink /> : <button type="button" onClick={run} disabled={running} className="rounded-lg bg-accent px-4 py-1.5 text-[0.8125rem] font-semibold text-on-accent hover:bg-accent/90 disabled:opacity-60">
            {running ? 'Running…' : 'Run ▸'}
          </button>}
        </div>
      </div>
      <div className="p-2"><Editor value={code} onChange={onChange} onRun={STATIC_SITE ? undefined : run} errors={result?.phase === 'compile' ? result.compileErrors : undefined} /></div>
      {showStdin && (
        <div className="px-3 pb-2">
          <label className="text-xs text-ink-3">Standard input
            <textarea value={stdin} onChange={(e) => setStdin(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-line bg-surface-2 p-2 font-mono text-xs text-ink" />
          </label>
        </div>
      )}
      {STATIC_SITE ? expectedOutput !== undefined && (
        <div className="border-t border-line bg-surface-2/30 px-3 py-2">
          <p className="text-xs text-ink-3">Expected output</p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap pt-1 font-mono text-[0.8125rem] text-ink">{expectedOutput}</pre>
        </div>
      ) : <div className="border-t border-line bg-surface-2/30"><RunOutput result={result} error={error} running={running} expected={expectedOutput} expectRace={expectRace && race} /></div>}
    </div>
  )
}
