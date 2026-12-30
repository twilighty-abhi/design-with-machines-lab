/** Client for the sandboxed Go runner (server/). Real execution only — no simulation here. */

import { STATIC_SITE } from './site.ts'

export interface CompileError { line: number; col: number; msg: string }
export interface TestResult { name: string; passed: boolean; output: string }
export interface RunResult {
  ok: boolean
  stdout: string
  stderr: string
  exitCode: number
  timedOut: boolean
  durationMs: number
  compileErrors: CompileError[]
  stdoutTruncated?: boolean
  tests?: TestResult[]
  phase: 'compile' | 'run'
}
export interface Health {
  ok: boolean
  go: string
  sandbox: string
  /** The runner accepts `race: true` (race detector, CGO_ENABLED=1 -race). */
  race?: boolean
  raceError?: string
}

/** A program run with the race detector exits 66 after reporting a race. */
export const raceReported = (r: RunResult) => r.exitCode === 66 && r.stderr.includes('WARNING: DATA RACE')

export class RunnerUnavailable extends Error {}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  if (STATIC_SITE) throw new RunnerUnavailable('Go code does not run on the website. Install Design with Machines Lab on your machine to run it.')
  let res: Response
  try {
    res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new RunnerUnavailable('Cannot reach the Go runner. Start it with scripts/start.sh (or scripts/dev.sh).')
  }
  if (res.status === 429) throw new Error('Too many runs at once — wait a moment and try again.')
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    if (res.status === 503 && t.includes('race detector unavailable')) throw new Error('The race detector is not available on this runner: ' + (safeError(t) ?? t.slice(0, 300)))
    if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504) throw new RunnerUnavailable('The Go runner is not running. Start it with scripts/start.sh (or scripts/dev.sh).')
    throw new Error(`Runner error ${res.status}: ${t.slice(0, 300)}`)
  }
  return res.json() as Promise<T>
}

function safeError(body: string): string | undefined {
  try { return (JSON.parse(body) as { error?: string }).error } catch { return undefined }
}

/** `race`: build with the race detector (only when `runnerHealth()` reports `race: true`). */
export const runGo = (code: string, stdin?: string, signal?: AbortSignal, race?: boolean) =>
  post<RunResult>('/api/run', { code, mode: 'run', stdin, ...(race ? { race: true } : {}) }, signal)
export const testGo = (code: string, testCode: string, signal?: AbortSignal, race?: boolean) =>
  post<RunResult>('/api/run', { code, mode: 'test', testCode, ...(race ? { race: true } : {}) }, signal)
export const formatGo = (code: string) => post<{ code: string; error?: string }>('/api/format', { code })

let healthCache: Promise<Health | null> | undefined
export function runnerHealth(force = false): Promise<Health | null> {
  if (STATIC_SITE) return Promise.resolve(null)
  if (!healthCache || force)
    healthCache = fetch('/api/health')
      .then((r) => (r.ok ? (r.json() as Promise<Health>) : null))
      .catch(() => null)
  return healthCache
}

/** Same normalization as scripts/verify-content.ts. */
export const normOutput = (s: string) =>
  s.replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '')
