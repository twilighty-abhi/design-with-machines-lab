/** Client-side full-text search over every piece of course content. */
import { glossary, levels, projects, reference, lessonsById } from '../content/index.ts'

export type HitKind = 'lesson' | 'planned' | 'module' | 'level' | 'project' | 'glossary' | 'reference' | 'exercise'
export interface Doc { kind: HitKind; title: string; subtitle: string; href: string; title_l: string; body_l: string }
export interface Hit extends Doc { score: number; snippet?: string }

const strip = (s: string) => s.replace(/[`*#>[\]()]/g, ' ').replace(/\s+/g, ' ')

let docs: Doc[] | undefined
function build(): Doc[] {
  const out: Doc[] = []
  const add = (kind: HitKind, title: string, subtitle: string, href: string, body: string) =>
    out.push({ kind, title, subtitle, href, title_l: title.toLowerCase(), body_l: strip(body).toLowerCase() })
  for (const lv of levels) {
    add('level', `Level ${lv.number}: ${lv.title}`, lv.goal, `/roadmap#${lv.id}`, [lv.goal, ...lv.objectives].join(' '))
    for (const m of lv.modules) {
      add('module', m.title, `Level ${lv.number} · module ${m.number}`, `/roadmap#${m.id}`, [m.summary, ...m.concepts].join(' '))
      for (const meta of m.lessons) {
        const l = lessonsById[meta.id]
        if (l) {
          add('lesson', l.title, `L${lv.number} · ${m.title}`, `/lesson/${l.id}`,
            [meta.summary, ...l.objectives, l.intro, l.internals, l.example.code, ...l.summary, ...l.mistakes.map((x) => x.title + ' ' + x.explanation), ...(m.concepts)].join(' '))
          for (const ex of l.exercises) add('exercise', ex.title, `Exercise · ${l.title}`, `/lesson/${l.id}#exercise`, ex.prompt)
        } else add('planned', meta.title, `Planned · L${lv.number} · ${m.title}`, `/lesson/${meta.id}`, meta.summary + ' ' + m.concepts.join(' '))
      }
    }
  }
  for (const p of projects) add('project', p.title, `Project · ${p.tier}`, `/projects/${p.id}`, [p.summary, p.description, ...p.learn, ...p.features].join(' '))
  for (const g of glossary) add('glossary', g.term, 'Glossary', `/glossary#${g.id}`, g.definition)
  for (const sec of reference) for (const it of sec.items) add('reference', it.title, `Reference · ${sec.title}`, `/reference#${sec.id}`, (it.description ?? '') + ' ' + (it.code ?? ''))
  return out
}

const weight: Record<HitKind, number> = { lesson: 1.3, glossary: 1.2, reference: 1.1, project: 1, module: 1, level: 0.9, exercise: 0.9, planned: 0.7 }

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
