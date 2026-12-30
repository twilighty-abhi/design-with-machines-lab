/**
 * Blueprints: a whole kind of product (a SaaS app, an online shop...) designed from day one to
 * large scale, one stage at a time. Each stage is a scene plus what changed, why it had to
 * change, the signals that say the next stage is coming, and rough gauges (users, traffic, data,
 * servers, monthly bill). Click any part of the scene to see what it is and why it is there.
 *
 * Content: src/content/blueprints/<id>.ts exporting `blueprint`.
 * Validate with `node scripts/check-extras.ts blueprints`.
 */
import type { Md } from './viz.ts'
import type { PacketKind, Scene, StoryGo } from './story.ts'
import type { Gauge, GaugeValues, StoryRef } from './practice.ts'

export interface BlueprintPart {
  name: string
  /** What it does and why it is there, 1–2 sentences. */
  what: Md
  /** How this part usually looks in a Go codebase or deployment, 1 sentence. */
  go?: Md
  see?: StoryRef
}

export interface BlueprintStage {
  title: string
  /** Scale this stage is built for, e.g. "up to 10k users". */
  scale: string
  /** 1–3 short paragraphs. */
  body: Md[]
  /** What forced this stage: the pain at the end of the previous one. Omit on stage 0. */
  trigger?: Md
  /** "+ added", "− removed", "~ changed". ≤ 6. */
  changes: string[]
  /** Signals that tell you it is time for the next stage. 2–4. */
  watch: string[]
  values: GaugeValues
  scene: Scene
  go?: StoryGo
}

export interface Blueprint {
  id: string
  title: string
  blurb: string
  /** "Think of a project tracker, a CRM or an invoicing tool." */
  example: string
  /** 3 short traits, e.g. "Mostly reads", "Busy in office hours". */
  traits: string[]
  /** The assumptions behind the numbers (they are rough). */
  assumes: string
  legend: (PacketKind | { kind: PacketKind; label: string })[]
  gauges: Gauge[]
  /** Clickable parts, keyed by entity id (the same id across stages). */
  parts: Record<string, BlueprintPart>
  /** 5–7 stages from one server to large scale. */
  stages: BlueprintStage[]
  /** How to think about growing this kind of system: 3–5 principles. */
  thinking: string[]
  lessons: string[]
}
