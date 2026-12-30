/**
 * Validates every story in src/content/stories against src/types/story.ts and the catalog.
 *
 *   node scripts/check-stories.ts            # all stories
 *   node scripts/check-stories.ts caching    # only ids starting with "caching"
 *
 * Errors (exit 1): catalog/file mismatch, broken references (links → entities, flows → links,
 * route continuity, metric ids, goal steps, lesson ids), unknown kinds, Go excerpts that gofmt
 * cannot parse. Warnings: length limits and style rules from the content guide.
 */
import { existsSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { storyEntries, storyParts } from '../src/content/stories/catalog.ts'
import { lessonIndex } from '../src/content/generated/lesson-index.ts'
import type { Scene, Story } from '../src/types/story.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dir = resolve(here, '../src/content/stories')
const prefix = process.argv[2] ?? ''

const ENTITY = new Set(['users', 'user', 'phone', 'browser', 'dns', 'cdn', 'lb', 'gateway', 'firewall', 'server', 'service', 'worker', 'function', 'job', 'goroutine', 'channel', 'scheduler', 'mutex', 'db', 'replica', 'cache', 'shard', 'index', 'log', 'storage', 'search', 'kv', 'queue', 'topic', 'stream', 'monitor', 'auth', 'vault', 'ci', 'registry', 'region', 'zone', 'note'])
const STATE = new Set(['ok', 'hot', 'down', 'off', 'new', 'ghost', 'slow'])
const PACKET = new Set(['req', 'res', 'heavy', 'slow', 'write', 'msg', 'ping', 'fail', 'retry', 'mine', 'poison'])
const CHAPTER = new Set(['setup', 'problem', 'solution', 'technique', 'tradeoff', 'case', 'insight', 'recap'])
const TONE = new Set(['green', 'red', 'amber', 'violet', 'blue', 'gray'])
const ICON = new Set(['alert', 'check', 'clock', 'hourglass', 'layers', 'lock', 'unlock', 'replay', 'globe', 'timer', 'list', 'hash', 'activity', 'key', 'network', 'database', 'id', 'gauge', 'file', 'users', 'user', 'shield', 'server', 'bug', 'heart', 'trend', 'split', 'merge', 'search', 'filter', 'ban', 'flag', 'eye', 'zap', 'refresh', 'undo', 'bot', 'go', 'box', 'cloud', 'mail'])
const LINKSTYLE = new Set(['solid', 'dashed', 'off', 'cut', 'beat'])
const UNIT = new Set(['ms', 'pct', 'rps', 'usd', 'bytes', 'count', 'none'])

let errors = 0
let warnings = 0
const err = (where: string, msg: string) => { errors++; console.error(`✗ ${where}: ${msg}`) }
const warn = (where: string, msg: string) => { warnings++; console.warn(`! ${where}: ${msg}`) }

const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'catalog.ts' && f !== 'load.ts').map((f) => f.slice(0, -3))
const ids = new Set(storyEntries.map((e) => e.id))
const partIds = new Set(storyParts.map((p) => p.id))
if (ids.size !== storyEntries.length) err('catalog', 'duplicate story ids')
for (const e of storyEntries) if (!partIds.has(e.part)) err(`catalog ${e.id}`, `unknown part ${e.part}`)
for (const f of files) if (!ids.has(f)) err(`stories/${f}.ts`, 'file has no catalog entry')

const gofmt = (() => {
  const local = resolve(here, '../../toolchain/go/bin/gofmt')
  if (existsSync(local)) return local
  const r = spawnSync('gofmt', ['-h'], { encoding: 'utf8' })
  return r.error ? null : 'gofmt'
})()
if (!gofmt) warn('gofmt', 'not found; Go excerpts are not parsed')

function parsesAsGo(code: string): string | null {
  if (!gofmt) return null
  const tries = [code, `package p\n${code}`, `package p\nfunc _() {\n${code}\n}`]
  let first = ''
  for (const src of tries) {
    const r = spawnSync(gofmt, ['-e'], { input: src, encoding: 'utf8' })
    if (r.status === 0) return null
    if (!first) first = r.stderr.trim().split('\n')[0] ?? 'parse error'
  }
  return first
}

function checkScene(where: string, s: Scene, legend: Set<string>) {
  const ents = s.entities ?? {}
  if (!Object.keys(ents).length) err(where, 'scene has no entities')
  for (const [id, e] of Object.entries(ents)) {
    const w = `${where} entity ${id}`
    if (!ENTITY.has(e.kind)) err(w, `unknown kind ${e.kind}`)
    if (typeof e.x !== 'number' || typeof e.y !== 'number') err(w, 'x and y must be numbers')
    if (e.state && !STATE.has(e.state)) err(w, `unknown state ${e.state}`)
    if (e.load !== undefined && (e.load < 0 || e.load > 1)) err(w, 'load must be 0..1')
    if ((e.kind === 'region' || e.kind === 'zone') && (!e.w || !e.h)) err(w, 'region/zone needs w and h')
    if (e.label && e.label.length > 22) warn(w, `label over 22 chars: "${e.label}"`)
    if (e.sub && e.sub.length > 24) warn(w, `sub over 24 chars: "${e.sub}"`)
    if ((e.tags?.length ?? 0) > 3) warn(w, 'more than 3 tags')
    for (const t of e.tags ?? []) {
      if (t.tone && !TONE.has(t.tone)) err(w, `unknown tone ${t.tone}`)
      if (t.icon && !ICON.has(t.icon)) err(w, `unknown icon ${t.icon}`)
    }
  }
  const links = s.links ?? {}
  for (const [id, l] of Object.entries(links)) {
    const w = `${where} link ${id}`
    if (!ents[l.from]) err(w, `from "${l.from}" is not an entity in this scene`)
    if (!ents[l.to]) err(w, `to "${l.to}" is not an entity in this scene`)
    if (l.style && !LINKSTYLE.has(l.style)) err(w, `unknown style ${l.style}`)
    if (l.fail !== undefined && (l.fail < 0 || l.fail > 1)) err(w, 'fail must be 0..1')
  }
  for (const [i, f] of (s.flows ?? []).entries()) {
    const w = `${where} flow ${i}`
    if (!(f.rate > 0)) err(w, 'rate must be > 0')
    if (f.kind && !PACKET.has(f.kind)) err(w, `unknown packet kind ${f.kind}`)
    for (const k of f.pattern ?? []) if (!PACKET.has(k)) err(w, `unknown packet kind ${k}`)
    for (const k of [f.kind ?? 'req', ...(f.pattern ?? []), ...(f.back ? ['res'] : [])]) if (!legend.has(k)) warn(w, `packet kind "${k}" is not in the story legend`)
    if (!f.route?.length) { err(w, 'empty route'); continue }
    // continuity: the set of nodes a packet can be at after each hop
    let at: Set<string> | null = null
    for (const hop of f.route) {
      const opts = Array.isArray(hop) ? hop : [hop]
      if (Array.isArray(hop) && f.pick === 'weights' && f.weights?.length !== hop.length) err(w, 'weights length must match the fork')
      const next = new Set<string>()
      for (const lid of opts) {
        const l = links[lid]
        if (!l) { err(w, `link "${lid}" is not in this scene`); continue }
        if (at === null) { next.add(l.to); next.add(l.from) }
        else if (at.has(l.from)) next.add(l.to)
        else if (at.has(l.to)) next.add(l.from)
        else err(w, `link "${lid}" does not continue from the previous hop`)
      }
      at = next
    }
  }
}

const only = storyEntries.filter((e) => e.id.startsWith(prefix))
for (const entry of only) {
  const file = join(dir, `${entry.id}.ts`)
  if (!existsSync(file)) { warn(`stories/${entry.id}.ts`, 'not written yet'); continue }
  let story: Story
  try {
    story = (await import(pathToFileURL(file).href)).story as Story
  } catch (e) { err(entry.id, `failed to load: ${(e as Error).message}`); continue }
  if (!story) { err(entry.id, 'file does not export `story`'); continue }
  const W = story.id ?? entry.id
  for (const k of ['id', 'part', 'title'] as const) if (story[k] !== entry[k]) err(W, `${k} "${story[k]}" differs from catalog "${entry[k]}"`)
  if (story.steps.length < 6 || story.steps.length > 14) warn(W, `${story.steps.length} steps (aim for 7–12)`)
  if (story.metrics.length < 2 || story.metrics.length > 5) warn(W, 'use 2–5 metrics')
  for (const m of story.metrics) if (m.unit && !UNIT.has(m.unit)) err(W, `metric ${m.id}: unknown unit ${m.unit}`)
  const metricIds = new Set(story.metrics.map((m) => m.id))
  const legend = new Set(story.legend.map((l) => (typeof l === 'string' ? l : l.kind)))
  for (const k of legend) if (!PACKET.has(k)) err(W, `legend: unknown packet kind ${k}`)
  for (const g of story.goals) if (g.step < 0 || g.step >= story.steps.length) err(W, `goal "${g.text}" points at missing step ${g.step}`)
  if (story.lessons.length < 2) warn(W, 'link at least 2 lessons')
  for (const l of story.lessons) if (!lessonIndex[l]) err(W, `lessons: unknown lesson id ${l}`)
  if (!story.goTakeaway?.trim()) err(W, 'goTakeaway is empty')
  if (!story.modelNote?.trim()) err(W, 'modelNote is empty')
  if (story.steps.at(-1)?.chapter !== 'recap') warn(W, 'last step should be a recap')
  let goSteps = 0
  for (const [i, st] of story.steps.entries()) {
    const w = `${W} step ${i} (${st.short})`
    if (!CHAPTER.has(st.chapter)) err(w, `unknown chapter ${st.chapter}`)
    if (st.short.split(/\s+/).length > 3) warn(w, 'short label over 3 words')
    if (!st.body?.length || st.body.length > 3) warn(w, 'body should have 1–3 paragraphs')
    for (const p of st.body) if (/<[a-z][^>]*>/i.test(p)) err(w, 'body contains HTML; use Md (`code`, **bold**, *italic*)')
    if ((st.changes?.length ?? 0) > 5) warn(w, 'more than 5 changes')
    for (const c of st.changes ?? []) if (!/^[+~−-] /.test(c)) warn(w, `change should start with "+ ", "− " or "~ ": "${c}"`)
    for (const k of Object.keys(st.metrics ?? {})) if (!metricIds.has(k)) err(w, `metric "${k}" is not declared in story.metrics`)
    checkScene(w, st.scene, legend)
    if (st.go) {
      goSteps++
      if (st.go.code.split('\n').length > 25) warn(w, 'Go excerpt over 25 lines')
      if (st.go.lesson && !lessonIndex[st.go.lesson]) err(w, `go.lesson: unknown lesson id ${st.go.lesson}`)
      const p = parsesAsGo(st.go.code)
      if (p) err(w, `Go excerpt does not parse: ${p}`)
    }
  }
  if (goSteps < 1) warn(W, 'no step has a Go excerpt (aim for 2–3)')
}

const written = only.filter((e) => existsSync(join(dir, `${e.id}.ts`))).length
console.log(`${written}/${only.length} stories written · ${errors} errors · ${warnings} warnings`)
process.exit(errors ? 1 : 0)
