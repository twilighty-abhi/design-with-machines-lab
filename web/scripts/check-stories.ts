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
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { storyEntries, storyParts } from '../src/content/stories/catalog.ts'
import { lessonIndex } from '../src/content/generated/lesson-index.ts'
import type { Story } from '../src/types/story.ts'
import { CHAPTER, PACKET, UNIT, checkScene, checkThinking, parsesAsGo, warnIfNoGofmt } from './scene-check.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dir = resolve(here, '../src/content/stories')
const prefix = process.argv[2] ?? ''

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

warnIfNoGofmt(warn)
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
  checkThinking(W, story.thinking, err, warn, process.env.REQUIRE_THINKING === '1')
  let predicts = 0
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
    checkScene(w, st.scene, legend, err, warn)
    if (st.predict) { predicts++; if (!st.predict.question.trim().endsWith('?')) warn(w, 'predict.question should be a question') }
    if (st.go) {
      goSteps++
      if (st.go.code.split('\n').length > 25) warn(w, 'Go excerpt over 25 lines')
      if (st.go.lesson && !lessonIndex[st.go.lesson]) err(w, `go.lesson: unknown lesson id ${st.go.lesson}`)
      const p = parsesAsGo(st.go.code)
      if (p) err(w, `Go excerpt does not parse: ${p}`)
    }
  }
  if (goSteps < 1) warn(W, 'no step has a Go excerpt (aim for 2–3)')
  if (process.env.REQUIRE_THINKING === '1' && (predicts < 2 || predicts > 4)) warn(W, `${predicts} predict prompts (aim for 2–4)`)
}

const written = only.filter((e) => existsSync(join(dir, `${e.id}.ts`))).length
console.log(`${written}/${only.length} stories written · ${errors} errors · ${warnings} warnings`)
process.exit(errors ? 1 : 0)
