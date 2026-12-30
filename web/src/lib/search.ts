/** Client-side full-text search over every piece of course content. */
import { useEffect, useState } from 'react'
import { levels, lessonIndex } from '../content/catalog.ts'
import { flatById } from './course.ts'
import { lessonsForTerm, loadGlossary } from './glossary.ts'
import type { DesignChallenge, GlossaryTerm, Project, ReferenceSection } from '../types/content.ts'
import type { StoryEntry, StoryPart } from '../types/story.ts'
import type { PracticeMeta } from '../content/practice/load.ts'
import type { BlueprintEntry } from '../content/blueprints/load.ts'
import type { CheatsheetEntry } from '../content/cheatsheets/load.ts'

/**
 * Only levels, modules and lesson titles are always loaded. Two lazy parts arrive the first
 * time search is used, each in its own chunk: the catalog extras (projects, challenges,
 * glossary, reference; small, so their hits show up quickly) and the lesson text corpus.
 */
type LessonDocs = Record<string, { body: string; exercises: { title: string; prompt: string }[] }>
let lessonDocs: LessonDocs | undefined
let extras: { projects: Project[]; challenges: DesignChallenge[]; glossary: GlossaryTerm[]; reference: ReferenceSection[]; stories: StoryEntry[]; storyParts: StoryPart[]; practice: PracticeMeta[] } | undefined
let loading: Promise<void> | undefined
/** Blueprints and cheatsheets: their own lazy chunks, arriving on their own. */
let sheets: { blueprints: BlueprintEntry[]; cheatsheets: CheatsheetEntry[] } | undefined
const listeners = new Set<() => void>()
const arrived = () => { docs = undefined; for (const l of listeners) l() }
export function loadSearchCorpus(): Promise<void> {
  loading ??= Promise.all([
    Promise.all([import('../content/projects-all.ts'), import('../content/challenges.ts'), loadGlossary(), import('../content/reference.ts'), import('../content/stories/catalog.ts'), import('../content/stories/load.ts'), import('../content/practice/load.ts').then((m) => m.loadPracticeIndex()).catch(() => [] as PracticeMeta[])]).then(
      ([p, c, g, r, sc, sl, pr]) => {
        extras = { projects: p.projects, challenges: c.challenges, glossary: g, reference: r.reference, stories: sc.storyEntries.filter((e) => sl.availableStories.has(e.id)), storyParts: sc.storyParts, practice: pr }
        arrived()
      },
    ),
    import('../content/generated/lesson-search.ts').then((m) => { lessonDocs = Object.fromEntries(m.lessonSearchDocs.map((d) => [d.id, d])); arrived() }),
    Promise.all([
      import('../content/blueprints/load.ts').then((m) => m.loadBlueprintEntries()).catch(() => [] as BlueprintEntry[]),
      import('../content/cheatsheets/load.ts').then((m) => m.loadCheatsheetEntries()).catch(() => [] as CheatsheetEntry[]),
    ]).then(([blueprints, cheatsheets]) => { sheets = { blueprints, cheatsheets }; arrived() }),
  ]).then(
    () => {},
    (e: unknown) => { loading = undefined; throw e },
  )
  return loading
}
/** Re-renders as the lazy parts arrive; returns whether all of them have. */
export function useSearchCorpus(enabled = true): boolean {
  const [, bump] = useState(0)
  useEffect(() => {
    const l = () => bump((n) => n + 1)
    if (!enabled) return
    listeners.add(l)
    loadSearchCorpus().catch(() => {})
    return () => { listeners.delete(l) }
  }, [enabled])
  return !!lessonDocs && !!extras
}

export type HitKind = 'lesson' | 'planned' | 'module' | 'level' | 'project' | 'glossary' | 'reference' | 'exercise' | 'challenge' | 'lab' | 'story' | 'practice' | 'blueprint' | 'cheatsheet'
export interface Doc { kind: HitKind; title: string; subtitle: string; href: string; title_l: string; body_l: string }
export interface Hit extends Doc { score: number; snippet?: string }

const strip = (s: string) => s.replace(/[`*#>[\]()]/g, ' ').replace(/\s+/g, ' ')

let docs: Doc[] | undefined
function build(): Doc[] {
  const out: Doc[] = []
  const add = (kind: HitKind, title: string, subtitle: string, href: string, body: string) =>
    out.push({ kind, title, subtitle, href, title_l: title.toLowerCase(), body_l: strip(body).toLowerCase() })
  for (const lv of levels) {
    add('level', `${lv.id.toUpperCase()}: ${lv.title}`, lv.goal, `/roadmap?track=${lv.track ?? 'go'}#${lv.id}`, [lv.goal, ...lv.objectives].join(' '))
    for (const m of lv.modules) {
      add('module', m.title, `${lv.id.toUpperCase()} · module ${m.number}`, `/roadmap?track=${lv.track ?? 'go'}#${m.id}`, [m.summary, ...m.concepts].join(' '))
      for (const meta of m.lessons) {
        const l = lessonIndex[meta.id]
        if (l) {
          const full = lessonDocs?.[l.id]
          add('lesson', l.title, `${lv.id.toUpperCase()} · ${m.title}`, `/lesson/${l.id}`,
            [meta.summary, full?.body ?? '', ...(m.concepts)].join(' '))
          for (const ex of full?.exercises ?? []) add('exercise', ex.title, `Exercise · ${l.title}`, `/lesson/${l.id}#exercise`, ex.prompt)
        } else add('planned', meta.title, `Planned · ${lv.id.toUpperCase()} · ${m.title}`, `/lesson/${meta.id}`, meta.summary + ' ' + m.concepts.join(' '))
      }
    }
  }
  const { projects = [], challenges = [], glossary = [], reference = [], stories = [], storyParts = [], practice = [] } = extras ?? {}
  const practiceKind = { incident: 'Incident', spot: 'Spot it', drill: 'Drill', quiz: 'Quick check' } as const
  for (const it of practice) {
    const part = storyParts.find((p) => p.id === it.part)
    add('practice', it.title, `Practice · ${practiceKind[it.kind]} · ${part?.title ?? it.part}`, `/practice/${it.id}`, [it.blurb, it.ask ?? '', part?.title ?? '', 'practice exercise', practiceKind[it.kind]].join(' '))
  }
  for (const st of stories) {
    const part = storyParts.find((p) => p.id === st.part)
    add('story', st.title, `Story · ${part?.title ?? st.part} · ${st.minutes} min`, `/stories/${st.id}`, [st.summary, part?.title ?? '', 'story animated scene'].join(' '))
  }
  for (const b of sheets?.blueprints ?? []) {
    add('blueprint', b.title, `Blueprint · ${b.stages.length} stages · ${b.stages[0]?.scale ?? ''} → ${b.stages[b.stages.length - 1]?.scale ?? ''}`, `/blueprints/${b.id}`,
      [b.blurb, b.example, ...b.traits, ...b.stages.map((st) => st.title), ...b.parts, 'blueprint architecture scale stages'].join(' '))
  }
  for (const c of sheets?.cheatsheets ?? []) {
    add('cheatsheet', c.title, 'Cheatsheet', `/cheatsheets/${c.part}`, [c.blurb, ...c.sections.map((x) => x.title), 'cheatsheet cheat sheet summary'].join(' '))
    for (const x of c.sections) add('cheatsheet', x.title, `Cheatsheet · ${c.title}`, `/cheatsheets/${c.part}#${x.slug}`, x.text)
  }
  for (const p of projects) add('project', p.title, `Project · ${p.tier}`, `/projects/${p.id}`, [p.summary, p.description, ...p.learn, ...p.features].join(' '))
  for (const c of challenges) add('challenge', c.title, `Design challenge · ${c.tier}`, `/challenges/${c.id}`, [c.summary, c.problem, ...c.functional].join(' '))
  for (const [id, t, b] of [['architecture', 'Architecture designer', 'canvas components load balancer api gateway kafka redis postgres validation single point of failure'], ['distributed', 'Distributed systems lab', 'cap quorum raft leader election partition saga idempotency backpressure 2pc'], ['database', 'Database internals lab', 'sql b-tree index explain mvcc isolation deadlock replication sharding'], ['scalability', 'Scalability simulator', 'throughput latency p99 queueing cache load balancer rate limit consistent hashing'], ['cloud', 'Cloud & networking lab', 'docker containers kubernetes pods deployment ingress ci/cd terraform tcp dns tls http']])
    add('lab', t, 'Lab', `/labs/${id}`, b)
  for (const g of glossary) {
    const taught = lessonsForTerm(g.id).map((id) => flatById[id]?.meta.title).filter(Boolean)
    add('glossary', g.term, taught.length ? `Glossary · ${taught[0]}${taught.length > 1 ? ` +${taught.length - 1}` : ''}` : 'Glossary', `/glossary#${g.id}`, g.definition)
  }
  for (const sec of reference) for (const it of sec.items) add('reference', it.title, `Reference · ${sec.title}`, `/reference#${sec.id}`, (it.description ?? '') + ' ' + (it.code ?? ''))
  return out
}

const weight: Record<HitKind, number> = { story: 1.25, practice: 1.15, blueprint: 1.2, cheatsheet: 1.05, challenge: 1, lab: 1.1, lesson: 1.3, glossary: 1.2, reference: 1.1, project: 1, module: 1, level: 0.9, exercise: 0.9, planned: 0.7 }

export function search(q: string, limit = 30): Hit[] {
  docs ??= build()
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const hits: Hit[] = []
  for (const d of docs) {
    let score = 0
    let all = true
    for (const t of terms) {
      const inTitle = d.title_l.includes(t)
      const bodyIdx = d.body_l.indexOf(t)
      if (!inTitle && bodyIdx < 0) { all = false; break }
      score += (inTitle ? (d.title_l.startsWith(t) ? 12 : 8) : 0) + (bodyIdx >= 0 ? 1 + Math.min(3, d.body_l.split(t).length - 1) * 0.5 : 0)
    }
    if (!all) continue
    if (d.title_l === q.toLowerCase()) score += 20
    const i = d.body_l.indexOf(terms[0])
    const snippet = i >= 0 ? (i > 40 ? '…' : '') + d.body_l.slice(Math.max(0, i - 40), i + 90) + '…' : undefined
    hits.push({ ...d, score: score * weight[d.kind], snippet })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}
