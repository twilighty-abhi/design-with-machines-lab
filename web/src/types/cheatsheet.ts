/**
 * Cheatsheets: one dense, printable page per part of the course. Each section matches a story
 * and holds a few cards; each card holds blocks (tables, lists, numbers, symptom → fix rows...).
 *
 * Content: src/content/cheatsheets/<part>.ts exporting `cheatsheet`.
 * Validate with `node scripts/check-extras.ts cheatsheets`.
 */
import type { Md } from './viz.ts'
import type { StoryPartId } from './story.ts'
import type { StoryRef } from './practice.ts'

export type CheatBlock =
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'list'; items: Md[] }
  | { kind: 'steps'; items: Md[] }
  | { kind: 'tip' | 'warn'; text: Md }
  /** Numbers worth remembering: value + what it is. Say "order of magnitude" where it is. */
  | { kind: 'numbers'; items: { value: string; label: string }[] }
  /** "If you see this": symptom → likely cause → what to do. */
  | { kind: 'symptoms'; rows: { see: string; likely: string; act: string }[] }
  /** A short Go snippet (gofmt-formatted, ≤ 15 lines). */
  | { kind: 'code'; code: string; caption?: Md }

export interface CheatCard {
  title: string
  blocks: CheatBlock[]
  see?: StoryRef[]
  lessons?: string[]
}

export interface CheatSection {
  title: string
  /** The story this section summarises. */
  story?: string
  cards: CheatCard[]
}

export interface Cheatsheet {
  part: StoryPartId
  title: string
  blurb: string
  sections: CheatSection[]
}
