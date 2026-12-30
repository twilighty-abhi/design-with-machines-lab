/**
 * Practice items load on demand: one chunk per item (scenes included), never in the app's
 * entry chunk. The list page and search need only each item's card fields, so
 * `loadPracticeIndex()` loads the items once, keeps the slim metadata and lets the chunks
 * stay cached for when an item is opened.
 */
import type { PracticeItem } from '../../types/practice.ts'

const modules = import.meta.glob<{ item: PracticeItem }>(['./*.ts', '!./load.ts', '!./index.ts'])

/** Ids of the items whose file exists. */
export const availablePractice: ReadonlySet<string> = new Set(Object.keys(modules).map((k) => k.slice(2, -3)))

export function loadPractice(id: string): Promise<PracticeItem | undefined> {
  const m = modules[`./${id}.ts`]
  return m ? m().then((x) => x.item) : Promise.resolve(undefined)
}

export type PracticeKind = PracticeItem['kind']
export type PracticeMeta = Pick<PracticeItem, 'id' | 'kind' | 'title' | 'blurb' | 'part' | 'level' | 'minutes'> & {
  /** The question or ask, for search. */
  ask?: string
}

const slim = (it: PracticeItem): PracticeMeta => ({
  id: it.id, kind: it.kind, title: it.title, blurb: it.blurb, part: it.part, level: it.level, minutes: it.minutes,
  ask: it.kind === 'incident' || it.kind === 'spot' ? it.ask : it.kind === 'drill' ? it.rule : undefined,
})

let index: Promise<PracticeMeta[]> | undefined
/** Card metadata for every item, in file order. A broken item is skipped. */
export function loadPracticeIndex(): Promise<PracticeMeta[]> {
  index ??= Promise.all(
    Object.entries(modules).map(([, load]) => load().then((m) => (m.item ? slim(m.item) : undefined), () => undefined)),
  ).then((all) => all.filter((x): x is PracticeMeta => !!x))
  return index
}
