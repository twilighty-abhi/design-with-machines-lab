/**
 * Practice: short exercises that make the learner decide, not just read.
 *
 *   incident  a realistic production problem; pick one of 3–5 fixes and watch what happens
 *             (each option has its own outcome scene, gauge values and explanation)
 *   spot      click the parts of a scene that answer a question (single points of failure,
 *             the bottleneck, what blocks autoscaling...)
 *   drill     numeric questions generated fresh every round (napkin math, latency, nines...)
 *   quiz      a quick check over one part of the course
 *
 * Content: src/content/practice/<id>.ts exporting `item: PracticeItem`. Scenes reuse the story
 * scene contract (src/types/story.ts) and render with the same engine.
 * Validate with `node scripts/check-extras.ts practice`.
 */
import type { Md } from './viz.ts'
import type { PacketKind, Scene, StoryGo, StoryLevel, StoryPartId } from './story.ts'

/** A pointer into a story, optionally at a step (0-based). */
export interface StoryRef { story: string; step?: number }

export type Verdict = 'best' | 'ok' | 'bad'
/** How a gauge value reads. Shown with an icon and text, never colour alone. */
export type GaugeTone = 'good' | 'warn' | 'bad' | 'none'
export interface Gauge { key: string; label: string }
/** gauge key → [display text, tone], e.g. { p95: ['450 ms', 'bad'] } */
export type GaugeValues = Record<string, [string, GaugeTone]>

export interface Outcome {
  verdict: Verdict
  /** Headline of the result, e.g. "That's the fix", "Nothing changes for the database". */
  title: string
  /** 1–3 short paragraphs: what happened and why. */
  why: Md[]
  scene: Scene
  values: GaugeValues
  see?: StoryRef
  go?: StoryGo
}

interface PracticeBase {
  id: string
  title: string
  /** One sentence for the card. */
  blurb: string
  part: StoryPartId
  level: StoryLevel
  minutes: number
  legend?: (PacketKind | { kind: PacketKind; label: string })[]
  /** Lessons that go deeper (ids from the lesson index). */
  lessons?: string[]
}

export interface Incident extends PracticeBase {
  kind: 'incident'
  gauges: Gauge[]
  /** The situation, 1–3 paragraphs, with the clues needed to decide. */
  brief: Md[]
  /** The question, e.g. "What do you do first?" */
  ask: string
  start: { scene: Scene; values: GaugeValues }
  /** 3–5 options; exactly one 'best'. Wrong options must be tempting, not silly. */
  options: (Outcome & { text: string })[]
  /** How an experienced engineer would reason here, as 3–5 questions to ask before choosing. */
  thinking: string[]
  /** The lesson in one or two sentences. */
  takeaway: Md
}

export interface Spot extends PracticeBase {
  kind: 'spot'
  gauges: Gauge[]
  brief: Md[]
  /** Must say how many right answers there are, e.g. "Click the two parts...". */
  ask: string
  start: { scene: Scene; values: GaugeValues }
  /** Clickable entities (keys are entity ids in start.scene) with the outcome of clicking each. */
  targets: Record<string, Outcome & { name: string; right: boolean }>
  thinking: string[]
  takeaway: Md
}

/** One generated drill question. */
export interface DrillQuestion {
  prompt: Md
  /** The exact answer. */
  answer: number
  /** Shown after the input, e.g. "req/s", "servers", "GB", "minutes". */
  unit: string
  /** Accept answers within this factor of the answer (2 = within ×2). 1 means exact (after rounding to `decimals`). */
  tolerance: number
  decimals?: number
  /** The worked solution, step by step. */
  working: Md[]
}

export interface Drill extends PracticeBase {
  kind: 'drill'
  /** How answers are judged, e.g. "Within a factor of two counts". */
  rule: string
  /** Handy numbers shown beside the questions. */
  handy: string[]
  /** 4–6 fresh questions per round. Must be deterministic for a given `rng`. */
  round: (rng: () => number) => DrillQuestion[]
  thinking: string[]
  see?: StoryRef
}

export interface QuizQuestion {
  q: Md
  options: string[]
  answer: number
  why: Md
  see?: StoryRef
}

export interface QuickCheck extends PracticeBase {
  kind: 'quiz'
  /** 6–12 questions; scenario-style ("Your service does X; what...") beats definitions. */
  questions: QuizQuestion[]
}

export type PracticeItem = Incident | Spot | Drill | QuickCheck
