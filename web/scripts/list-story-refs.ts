/**
 * Lists every story-step reference in practice items, blueprints, cheatsheets and the thinking toolkit, with the
 * text around it and the title of the step it points at, so references that went stale after a step was
 * inserted into a story can be spotted (the validators only check that a step index is in range).
 *
 *   node scripts/list-story-refs.ts > refs.tsv          # file \t context \t → story[step] "step title"
 *   node scripts/list-story-refs.ts | grep cheatsheets/security
 */
import { readdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const c = join(web, 'src/content')
const stories = new Map<string, { title: string; steps: string[] }>()
for (const f of readdirSync(join(c, 'stories'))) {
  if (!f.endsWith('.ts') || f === 'catalog.ts' || f === 'load.ts') continue
  const s = (await import(pathToFileURL(join(c, 'stories', f)).href)).story
  stories.set(s.id, { title: s.title, steps: s.steps.map((x: { title: string; short: string }) => `${x.title}`) })
}
const out: string[] = []
const ref = (file: string, context: string, r?: { story: string; step?: number }) => {
  if (!r) return
  const s = stories.get(r.story)
  const step = r.step === undefined ? '(story)' : s?.steps[r.step] ?? '?? missing'
  out.push(`${file}\t${context.replace(/\s+/g, ' ').slice(0, 140)}\t→ ${r.story}[${r.step ?? '-'}] "${step}"`)
}
async function dir(d: string, exp: string) {
  const p = join(c, d)
  if (!existsSync(p)) return []
  const res: [string, any][] = []
  for (const f of readdirSync(p)) if (f.endsWith('.ts') && !['load.ts', 'index.ts'].includes(f) && !f.startsWith('_')) res.push([`${d}/${f}`, (await import(pathToFileURL(join(p, f)).href))[exp]])
  return res
}
for (const [f, it] of await dir('practice', 'item')) {
  if (it.kind === 'incident') for (const o of it.options) ref(f, `option: ${o.text} — ${o.title}`, o.see)
  if (it.kind === 'spot') for (const [k, o] of Object.entries<any>(it.targets)) ref(f, `target ${k}: ${o.name} — ${o.title}`, o.see)
  if (it.kind === 'drill') ref(f, `drill ${it.title}`, it.see)
  if (it.kind === 'quiz') for (const q of it.questions) ref(f, `Q: ${q.q}`, q.see)
}
for (const [f, b] of await dir('blueprints', 'blueprint')) for (const [k, p] of Object.entries<any>(b.parts)) ref(f, `part ${k}: ${p.name} — ${p.what}`, p.see)
for (const [f, s] of await dir('cheatsheets', 'cheatsheet')) for (const sec of s.sections) for (const card of sec.cards) for (const r of card.see ?? []) ref(f, `${sec.title} / ${card.title}`, r)
const tm = join(c, 'thinking/models.ts')
if (existsSync(tm)) for (const m of (await import(pathToFileURL(tm).href)).mentalModels) for (const r of m.see) ref('thinking/models.ts', `${m.name}: ${m.oneLine}`, r)
console.log(out.join('\n'))
console.error(`${out.length} refs`)
