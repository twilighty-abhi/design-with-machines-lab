/**
 * Loads blueprints on demand: one chunk per blueprint, nothing in the entry chunk.
 * `blueprintIds` comes from the file names alone (no content). `loadBlueprintEntries` loads every
 * blueprint once and keeps only the slim fields the index page and search need.
 */
import type { Blueprint } from '../../types/blueprint.ts'

const modules = import.meta.glob<{ blueprint: Blueprint }>(['./*.ts', '!./load.ts'])

/** Preferred order on the index page; any other file is listed after these, by id. */
const ORDER = ['saas', 'shop', 'marketplace', 'mobile-backend', 'media-sharing', 'realtime']
const rank = (id: string) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i }

export const blueprintIds: readonly string[] = Object.keys(modules)
  .map((k) => k.slice(2, -3))
  .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))

export function loadBlueprint(id: string): Promise<Blueprint | undefined> {
  const m = modules[`./${id}.ts`]
  return m ? m().then((x) => x.blueprint) : Promise.resolve(undefined)
}

/** The slim listing: what a card or a search hit shows (no scenes). */
export interface BlueprintEntry {
  id: string
  title: string
  blurb: string
  example: string
  traits: string[]
  stages: { title: string; scale: string }[]
  parts: string[]
}

let entries: Promise<BlueprintEntry[]> | undefined
export function loadBlueprintEntries(): Promise<BlueprintEntry[]> {
  entries ??= Promise.all(blueprintIds.map((id) => loadBlueprint(id))).then(
    (list) => list.filter((b): b is Blueprint => !!b).map((b) => ({
      id: b.id, title: b.title, blurb: b.blurb, example: b.example, traits: b.traits,
      stages: b.stages.map((s) => ({ title: s.title, scale: s.scale })),
      parts: Object.values(b.parts).map((p) => p.name),
    })),
    (e: unknown) => { entries = undefined; throw e },
  )
  return entries
}
