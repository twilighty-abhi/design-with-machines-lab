/**
 * The Thinking toolkit: reusable mental models and reasoning methods for engineering and system
 * design ("follow one request", "find the bottleneck", "ask what fails", "estimate first"...).
 * Lessons and stories point at these by id from their `thinking.models`.
 *
 * Content: src/content/thinking/models.ts exporting `mentalModels` and `thinkingGroups`.
 */
import type { Md } from './viz.ts'
import type { StoryRef } from './practice.ts'

export interface MentalModel {
  /** kebab-case, stable: lessons reference it. */
  id: string
  name: string
  /** One line: what the model says. */
  oneLine: string
  group: string
  /** The idea, 1–3 short paragraphs. */
  idea: Md
  /** When to reach for it. 2–4. */
  whenToUse: string[]
  /** How to apply it, step by step. 3–6. */
  howTo: string[]
  /** A worked example, preferably from a Go service. */
  example: Md
  /** Where the model misleads. 1–3. */
  pitfalls: string[]
  /** Stories and lessons where it is used. */
  see: StoryRef[]
  lessons: string[]
}

export interface ThinkingGroup { id: string; title: string; blurb: string }
