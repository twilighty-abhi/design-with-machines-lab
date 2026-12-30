/**
 * Loads cheatsheets on demand: one chunk per part, nothing in the entry chunk.
 * `cheatsheetParts` comes from the file names alone, in course order. `loadCheatsheetEntries`
 * loads every sheet once and keeps only the slim fields the index page and search need.
 */
import type { Cheatsheet, CheatBlock } from '../../types/cheatsheet.ts'
import { storyParts } from '../stories/catalog.ts'

const modules = import.meta.glob<{ cheatsheet: Cheatsheet }>(['./*.ts', '!./load.ts'])

const rank = (id: string) => { const i = storyParts.findIndex((p) => p.id === id); return i < 0 ? storyParts.length : i }

export const cheatsheetParts: readonly string[] = Object.keys(modules)
  .map((k) => k.slice(2, -3))
  .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))

export function loadCheatsheet(part: string): Promise<Cheatsheet | undefined> {
  const m = modules[`./${part}.ts`]
  return m ? m().then((x) => x.cheatsheet) : Promise.resolve(undefined)
}

/** URL fragment for a section title. */
export const sectionSlug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Plain text of a block, for search. */
export function blockText(b: CheatBlock): string {
  switch (b.kind) {
    case 'table': return [...b.head, ...b.rows.flat()].join(' ')
    case 'list': case 'steps': return b.items.join(' ')
    case 'tip': case 'warn': return b.text
    case 'numbers': return b.items.map((i) => `${i.value} ${i.label}`).join(' ')
    case 'symptoms': return b.rows.map((r) => `${r.see} ${r.likely} ${r.act}`).join(' ')
    case 'code': return b.caption ?? ''
  }
}

export interface CheatsheetEntry {
  part: string
  title: string
  blurb: string
  sections: { title: string; slug: string; cards: string[]; text: string }[]
}

let entries: Promise<CheatsheetEntry[]> | undefined
export function loadCheatsheetEntries(): Promise<CheatsheetEntry[]> {
  entries ??= Promise.all(cheatsheetParts.map((p) => loadCheatsheet(p))).then(
    (list) => list.filter((c): c is Cheatsheet => !!c).map((c) => ({
      part: c.part, title: c.title, blurb: c.blurb,
      sections: c.sections.map((s) => ({
        title: s.title, slug: sectionSlug(s.title), cards: s.cards.map((k) => k.title),
        text: s.cards.map((k) => [k.title, ...k.blocks.map(blockText)].join(' ')).join(' '),
      })),
    })),
    (e: unknown) => { entries = undefined; throw e },
  )
  return entries
}
