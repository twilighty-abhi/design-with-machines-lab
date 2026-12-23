/**
 * Verifies course content against the real Go toolchain (../toolchain/go).
 *
 *   node scripts/verify-content.ts            # all lessons
 *   node scripts/verify-content.ts l1-vars    # only lesson ids containing "l1-vars"
 *
 * Checks, per lesson:
 *  - runnable examples compile with `go vet` clean and print expectedOutput exactly
 *    (`race`: built with CGO_ENABLED=1 -race; `expectRace`: must exit 66 with a DATA RACE report)
 *  - predict questions print exactly their answer
 *  - findbug / mcq code is not executed
 *  - every exercise solution passes its check (output or go test)
 *  - every exercise starter does NOT already pass (warning only)
 *  - VizSpec exec steps reference valid line numbers
 *  - walkthrough line ranges are inside the example
 *  - quiz answers are in range
 *  - glossary: ids are unique, and every lesson glossary id and related id exists
 * Exit code 1 on any failure.
 */
import { execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lessonList, glossary } from '../src/content/index.ts'
import type { Lesson } from '../src/types/content.ts'

const here = dirname(fileURLToPath(import.meta.url))
const GO = resolve(here, '../../toolchain/go/bin/go')
if (!existsSync(GO)) throw new Error('Go toolchain not found at ' + GO)
const cacheDir = resolve(here, '../../.cache/verify')

const env = {
  ...process.env,
  GOROOT: resolve(here, '../../toolchain/go'),
  GOCACHE: join(cacheDir, 'gocache'),
  GOPATH: join(cacheDir, 'gopath'),
  GOFLAGS: '-mod=mod',
  GOTOOLCHAIN: 'local',
  GOPROXY: 'off',
  PATH: resolve(here, '../../toolchain/go/bin') + ':' + process.env.PATH,
}

type Res = { code: number; stdout: string; stderr: string }

/** Warm the build cache once, so a cold cache does not make the first `go run`s time out. */
async function warmCache(): Promise<void> {
  const marker = join(cacheDir, 'warm-std')
  if (existsSync(marker)) return
  mkdirSync(cacheDir, { recursive: true })
  process.stdout.write('warming the Go build cache (go build std, first run only)...\n')
  const r = await sh(['build', 'std'], resolve(here, '..'), 15 * 60_000)
  if (r.code === 0) writeFileSync(marker, new Date().toISOString())
}
function sh(args: string[], cwd: string, timeout = 30000, race = false, bin = GO): Promise<Res> {
  return new Promise((res) => {
    execFile(bin, args, { cwd, env: race ? { ...env, CGO_ENABLED: '1' } : env, timeout, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
      const killed = !!(err as { killed?: boolean } | null)?.killed
      res({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stdout, stderr: killed ? `timed out after ${timeout / 1000}s (go ${args.join(' ')})\n` + stderr : stderr })
    })
  })
}

const norm = (s: string) => s.replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '')

async function withDir<T>(files: Record<string, string>, f: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'golearn-'))
  writeFileSync(join(dir, 'go.mod'), 'module play\n\ngo 1.27\n')
  for (const [n, c] of Object.entries(files)) writeFileSync(join(dir, n), c)
  try { return await f(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

async function runProgram(code: string, race = false): Promise<Res & { vet: string }> {
  return withDir({ 'main.go': code }, async (dir) => {
    const vet = await sh(['vet', '.'], dir)
    if (!race) return { ...(await sh(['run', '.'], dir, 20000)), vet: vet.code ? vet.stderr : '' }
    // Race: build, then run the binary itself so its exit status (66 on a race) is exact.
    const b = await sh(['build', '-race', '-o', 'prog', '.'], dir, 120000, true)
    if (b.code !== 0) return { ...b, vet: '' }
    return { ...(await sh([], dir, 20000, true, join(dir, 'prog'))), vet: vet.code ? vet.stderr : '' }
  })
}
async function runTests(code: string, test: string, race = false): Promise<Res> {
  return withDir({ 'main.go': code, 'main_test.go': test }, (dir) => sh(['test', '-count=1', ...(race ? ['-race'] : []), '.'], dir, race ? 120000 : 30000, race))
}
const raced = (r: Res) => r.code === 66 && r.stderr.includes('WARNING: DATA RACE')

const failures: string[] = []
const warnings: string[] = []
const fail = (l: Lesson, m: string) => failures.push(`✗ [${l.id}] ${m}`)
const warn = (l: Lesson, m: string) => warnings.push(`! [${l.id}] ${m}`)

async function checkLesson(l: Lesson) {
  const lines = l.example.code.split('\n').length
  // structure
  for (const k of ['intro', 'analogy', 'internals'] as const) if (!l[k]?.trim()) fail(l, `missing ${k}`)
  if (!l.quiz.length) fail(l, 'no quiz questions')
  if (!l.exercises.length) fail(l, 'no exercises')
  if (!l.mistakes.length) fail(l, 'no mistakes')
  if (!l.furtherReading.length) fail(l, 'no further reading')
  for (const w of l.walkthrough) if (w.lines[0] < 1 || w.lines[1] > lines || w.lines[0] > w.lines[1]) fail(l, `walkthrough lines ${w.lines} outside 1..${lines}`)
  if (l.visual?.spec.kind === 'exec') {
    const p = l.visual.spec.props
    const n = p.code.split('\n').length
    p.steps.forEach((s, i) => { if (s.line < 1 || s.line > n) fail(l, `exec step ${i} line ${s.line} outside 1..${n}`) })
    if (!p.steps.length) fail(l, 'exec viz has no steps')
  }

  const jobs: Promise<void>[] = []
  // example
  if (l.example.runnable) {
    const ex = l.example
    if (ex.expectRace && !ex.race) fail(l, 'example sets expectRace without race')
    jobs.push(runProgram(ex.code, !!ex.race).then((r) => {
      if (ex.expectRace && !raced(r)) fail(l, `example should report a data race (exit 66), got exit ${r.code}:\n${r.stderr}`)
      else if (!ex.expectRace && r.code !== 0) fail(l, `example failed:\n${r.stderr}`)
      else if (r.vet) fail(l, `example go vet:\n${r.vet}`)
      else if (l.example.expectedOutput !== undefined && !l.example.nondeterministic && norm(r.stdout) !== norm(l.example.expectedOutput))
        fail(l, `example output mismatch\n--- expected\n${l.example.expectedOutput}\n--- got\n${r.stdout}`)
    }))
  } else if (!l.example.notRunnableReason) fail(l, 'non-runnable example without notRunnableReason')

  l.quiz.forEach((q, i) => {
    if (q.kind === 'mcq' && (q.answer < 0 || q.answer >= q.options.length)) fail(l, `quiz ${i} answer out of range`)
    if (q.kind === 'findbug') {
      const n = q.code.split('\n').length
      if (q.bugLines.some((b) => b < 1 || b > n)) fail(l, `quiz ${i} bugLines out of range`)
    }
    if (q.kind === 'predict') jobs.push(runProgram(q.code).then((r) => {
      if (r.code !== 0) fail(l, `predict quiz ${i} failed:\n${r.stderr}`)
      else if (norm(r.stdout) !== norm(q.answer)) fail(l, `predict quiz ${i} answer mismatch\n--- answer\n${q.answer}\n--- got\n${r.stdout}`)
    }))
  })

  for (const ex of l.exercises) {
    const check = async (code: string) => {
      if (ex.check.type === 'output') {
        const r = await runProgram(code)
        return { pass: r.code === 0 && norm(r.stdout) === norm(ex.check.expected), detail: r.stderr || r.stdout }
      }
      const r = await runTests(code, ex.check.testCode, !!ex.check.race)
      return { pass: r.code === 0, detail: r.stdout + r.stderr }
    }
    jobs.push(check(ex.solution).then((r) => { if (!r.pass) fail(l, `exercise ${ex.id} solution does not pass:\n${r.detail}`) }))
    jobs.push(check(ex.starter).then((r) => { if (r.pass) warn(l, `exercise ${ex.id} starter already passes`) }))
    if (ex.hints.length === 0) warn(l, `exercise ${ex.id} has no hints`)
  }
  await Promise.all(jobs)
}

const filter = process.argv[2]
const targets = lessonList.filter((l) => !filter || l.id.includes(filter))
const ids = new Set<string>()
for (const l of lessonList) { if (ids.has(l.id)) failures.push(`✗ duplicate lesson id ${l.id}`); ids.add(l.id) }
const termIds = new Set<string>()
for (const g of glossary) { if (termIds.has(g.id)) failures.push(`✗ duplicate glossary id ${g.id}`); termIds.add(g.id) }
for (const g of glossary) for (const r of g.related ?? []) if (!termIds.has(r)) failures.push(`✗ glossary ${g.id}: unknown related id ${r}`)
for (const l of lessonList) for (const t of l.glossary ?? []) if (!termIds.has(t)) fail(l, `unknown glossary id ${t}`)

await warmCache()
const POOL = 4
let i = 0
await Promise.all(Array.from({ length: POOL }, async () => {
  while (i < targets.length) { const l = targets[i++]; await checkLesson(l); process.stdout.write(`· ${l.id}\n`) }
}))

for (const w of warnings) console.log(w)
for (const f of failures) console.log(f)
console.log(`\n${targets.length} lessons checked, ${failures.length} failures, ${warnings.length} warnings`)
process.exit(failures.length ? 1 : 0)
