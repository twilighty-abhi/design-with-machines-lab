/**
 * Validates Practice, Blueprints, Cheatsheets, the Thinking toolkit and lesson thinking guides.
 *
 *   node scripts/check-extras.ts                 # everything
 *   node scripts/check-extras.ts practice [id]   # one area (practice | blueprints | cheatsheets | thinking | lessons)
 *
 * REQUIRE_THINKING=1 also warns about lessons without a thinking guide.
 */
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { lessonIndex } from '../src/content/generated/lesson-index.ts'
import { storyEntries, storyParts } from '../src/content/stories/catalog.ts'
import { mentalModelIds, thinkingGroupIds } from '../src/content/thinking/ids.ts'
import type { Lesson } from '../src/types/content.ts'
import type { PracticeItem, StoryRef, GaugeValues, Gauge } from '../src/types/practice.ts'
import type { Blueprint } from '../src/types/blueprint.ts'
import type { Cheatsheet } from '../src/types/cheatsheet.ts'
import type { MentalModel } from '../src/types/thinking.ts'
import { PACKET, checkScene, checkThinking, parsesAsGo, warnIfNoGofmt, type Report } from './scene-check.ts'

const here = dirname(fileURLToPath(import.meta.url))
const content = resolve(here, '../src/content')
const [area = '', prefix = ''] = process.argv.slice(2)

let errors = 0
let warnings = 0
const err: Report = (where, msg) => { errors++; console.error(`✗ ${where}: ${msg}`) }
const warn: Report = (where, msg) => { warnings++; console.warn(`! ${where}: ${msg}`) }
warnIfNoGofmt(warn)

const storyIds = new Set(storyEntries.map((e) => e.id))
const partIds = new Set(storyParts.map((p) => p.id))
const storySteps = new Map<string, number>()
async function stepsOf(id: string): Promise<number | undefined> {
  if (storySteps.has(id)) return storySteps.get(id)
  const f = join(content, 'stories', `${id}.ts`)
  if (!existsSync(f)) return undefined
  const n = ((await import(pathToFileURL(f).href)).story?.steps?.length ?? 0) as number
  storySteps.set(id, n)
  return n
}
async function checkRef(where: string, r: StoryRef | undefined) {
  if (!r) return
  if (!storyIds.has(r.story)) { err(where, `unknown story "${r.story}"`); return }
  const n = await stepsOf(r.story)
  if (r.step !== undefined && n !== undefined && (r.step < 0 || r.step >= n)) err(where, `story "${r.story}" has no step ${r.step} (0-based, ${n} steps)`)
}
function checkLessons(where: string, ids: string[] | undefined) {
  for (const l of ids ?? []) if (!lessonIndex[l]) err(where, `unknown lesson id ${l}`)
}
function checkGo(where: string, code: string | undefined) {
  if (!code) return
  const p = parsesAsGo(code)
  if (p) err(where, `Go does not parse: ${p}`)
}
function checkValues(where: string, gauges: Gauge[], v: GaugeValues) {
  const keys = new Set(gauges.map((g) => g.key))
  for (const k of Object.keys(v)) if (!keys.has(k)) err(where, `value for undeclared gauge "${k}"`)
  for (const g of gauges) if (!v[g.key]) warn(where, `no value for gauge "${g.key}"`)
}
const legendSet = (l?: (string | { kind: string })[]) => new Set((l ?? ['req', 'res']).map((x) => (typeof x === 'string' ? x : x.kind)))
async function loadDir<T>(dir: string, exportName: string): Promise<[string, T][]> {
  const d = join(content, dir)
  if (!existsSync(d)) return []
  const out: [string, T][] = []
  for (const f of readdirSync(d).filter((f) => f.endsWith('.ts') && !['index.ts', 'load.ts', 'catalog.ts'].includes(f))) {
    const id = f.slice(0, -3)
    if (!id.startsWith(prefix)) continue
    try {
      const m = await import(pathToFileURL(join(d, f)).href)
      if (!m[exportName]) { err(`${dir}/${f}`, `does not export \`${exportName}\``); continue }
      out.push([id, m[exportName] as T])
    } catch (e) { err(`${dir}/${f}`, `failed to load: ${(e as Error).message}`) }
  }
  return out
}

// ---- practice ----------------------------------------------------------------
async function practice() {
  const items = await loadDir<PracticeItem>('practice', 'item')
  for (const [file, it] of items) {
    const W = `practice/${file}`
    if (it.id !== file) err(W, `id "${it.id}" must match the file name`)
    if (!partIds.has(it.part)) err(W, `unknown part ${it.part}`)
    checkLessons(W, it.lessons)
    const legend = legendSet(it.legend)
    for (const k of legend) if (!PACKET.has(k)) err(W, `legend: unknown packet kind ${k}`)
    if (it.kind === 'incident' || it.kind === 'spot') {
      checkScene(`${W} start`, it.start.scene, legend, err, warn)
      checkValues(`${W} start`, it.gauges, it.start.values)
      if ((it.thinking?.length ?? 0) < 3) warn(W, 'thinking: aim for 3–5 questions')
      const outs = it.kind === 'incident' ? it.options.map((o, i) => [`option ${i}`, o] as const) : Object.entries(it.targets).map(([k, o]) => [`target ${k}`, o] as const)
      if (it.kind === 'incident') {
        if (it.options.length < 3 || it.options.length > 5) warn(W, 'use 3–5 options')
        if (it.options.filter((o) => o.verdict === 'best').length !== 1) err(W, 'exactly one option must be "best"')
      } else {
        for (const k of Object.keys(it.targets)) if (!it.start.scene.entities[k]) err(W, `target "${k}" is not an entity in the start scene`)
        const right = Object.values(it.targets).filter((t) => t.right).length
        if (!right) err(W, 'no right target')
      }
      for (const [name, o] of outs) {
        checkScene(`${W} ${name}`, o.scene, legend, err, warn)
        checkValues(`${W} ${name}`, it.gauges, o.values)
        await checkRef(`${W} ${name} see`, o.see)
        checkGo(`${W} ${name} go`, o.go?.code)
        if (o.go?.lesson && !lessonIndex[o.go.lesson]) err(`${W} ${name}`, `go.lesson: unknown lesson id ${o.go.lesson}`)
      }
    } else if (it.kind === 'drill') {
      await checkRef(`${W} see`, it.see)
      let seed = 1
      const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
      for (let r = 0; r < 20; r++) {
        const qs = it.round(rng)
        if (qs.length < 4 || qs.length > 6) warn(W, `round has ${qs.length} questions (aim for 4–6)`)
        for (const q of qs) {
          if (!Number.isFinite(q.answer)) err(W, `non-finite answer for "${q.prompt}"`)
          if (!(q.tolerance >= 1)) err(W, `tolerance must be ≥ 1 ("${q.prompt}")`)
          if (!q.working?.length) err(W, `no worked solution ("${q.prompt}")`)
        }
      }
    } else if (it.kind === 'quiz') {
      if (it.questions.length < 6 || it.questions.length > 12) warn(W, `${it.questions.length} questions (aim for 6–12)`)
      for (const [i, q] of it.questions.entries()) {
        if (q.answer < 0 || q.answer >= q.options.length) err(`${W} q${i}`, 'answer index out of range')
        await checkRef(`${W} q${i} see`, q.see)
      }
    } else err(W, `unknown kind ${(it as { kind: string }).kind}`)
  }
  console.log(`practice: ${items.length} items`)
}

// ---- blueprints --------------------------------------------------------------
async function blueprints() {
  const bps = await loadDir<Blueprint>('blueprints', 'blueprint')
  for (const [file, b] of bps) {
    const W = `blueprints/${file}`
    if (b.id !== file) err(W, `id "${b.id}" must match the file name`)
    if (b.stages.length < 5 || b.stages.length > 7) warn(W, `${b.stages.length} stages (aim for 5–7)`)
    checkLessons(W, b.lessons)
    const legend = legendSet(b.legend)
    for (const [k, p] of Object.entries(b.parts)) await checkRef(`${W} part ${k}`, p.see)
    const seen = new Set<string>()
    for (const [i, st] of b.stages.entries()) {
      const w = `${W} stage ${i}`
      checkScene(w, st.scene, legend, err, warn)
      checkValues(w, b.gauges, st.values)
      checkGo(`${w} go`, st.go?.code)
      if (i > 0 && !st.trigger) warn(w, 'no trigger (what forced this stage)')
      for (const id of Object.keys(st.scene.entities)) { seen.add(id); const e = st.scene.entities[id]; if (e.kind !== 'region' && e.kind !== 'zone' && e.kind !== 'note' && !b.parts[id]) warn(w, `entity "${id}" has no entry in parts`) }
    }
    for (const k of Object.keys(b.parts)) if (!seen.has(k)) warn(W, `part "${k}" never appears in a stage`)
  }
  console.log(`blueprints: ${bps.length}`)
}

// ---- cheatsheets -------------------------------------------------------------
async function cheatsheets() {
  const sheets = await loadDir<Cheatsheet>('cheatsheets', 'cheatsheet')
  for (const [file, c] of sheets) {
    const W = `cheatsheets/${file}`
    if (c.part !== file) err(W, `part "${c.part}" must match the file name`)
    if (!partIds.has(c.part)) err(W, `unknown part ${c.part}`)
    for (const s of c.sections) {
      if (s.story && !storyIds.has(s.story)) err(`${W} ${s.title}`, `unknown story ${s.story}`)
      for (const card of s.cards) {
        const w = `${W} ${s.title} / ${card.title}`
        for (const r of card.see ?? []) await checkRef(w, r)
        checkLessons(w, card.lessons)
        for (const b of card.blocks) {
          if (b.kind === 'table') for (const row of b.rows) if (row.length !== b.head.length) err(w, `table row has ${row.length} cells, header has ${b.head.length}`)
          if (b.kind === 'code') checkGo(w, b.code)
          if (b.kind === 'list' || b.kind === 'steps') for (const it of b.items) if (/<[a-z][^>]*>/i.test(it)) err(w, 'HTML in Md')
        }
      }
    }
  }
  console.log(`cheatsheets: ${sheets.length}`)
}

// ---- thinking toolkit ----------------------------------------------------------
async function thinking() {
  const f = join(content, 'thinking', 'models.ts')
  if (!existsSync(f)) { warn('thinking', 'models.ts not written yet'); return }
  const m = await import(pathToFileURL(f).href)
  const models = (m.mentalModels ?? []) as MentalModel[]
  const groups = new Set((m.thinkingGroups ?? []).map((g: { id: string }) => g.id))
  for (const g of thinkingGroupIds) if (!groups.has(g)) err('thinking', `group "${g}" missing from thinkingGroups`)
  const ids = new Set(models.map((x) => x.id))
  for (const id of Object.keys(mentalModelIds)) if (!ids.has(id)) err('thinking', `model "${id}" has no entry in models.ts`)
  for (const x of models) {
    const W = `thinking/${x.id}`
    if (!(x.id in mentalModelIds)) err(W, 'id not in ids.ts')
    else if (mentalModelIds[x.id as keyof typeof mentalModelIds].group !== x.group) err(W, 'group differs from ids.ts')
    for (const r of x.see) await checkRef(W, r)
    checkLessons(W, x.lessons)
    if (x.howTo.length < 3) warn(W, 'howTo: aim for 3–6 steps')
  }
  console.log(`thinking: ${models.length} models`)
}

// ---- lesson thinking guides ---------------------------------------------------
async function lessons() {
  const { lessonList } = await import('../src/content/index.ts')
  let withGuide = 0
  for (const l of lessonList as Lesson[]) {
    if (!l.id.startsWith(prefix)) continue
    if (l.thinking) withGuide++
    checkThinking(`lesson ${l.id}`, l.thinking, err, warn, process.env.REQUIRE_THINKING === '1')
  }
  console.log(`lessons: ${withGuide} with a thinking guide`)
}

const areas: Record<string, () => Promise<void>> = { practice, blueprints, cheatsheets, thinking, lessons }
for (const [name, fn] of Object.entries(areas)) if (!area || area === name) await fn()
console.log(`${errors} errors · ${warnings} warnings`)
process.exit(errors ? 1 : 0)
