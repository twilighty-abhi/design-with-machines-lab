/**
 * Course content schema. Content lives in src/content as plain TypeScript data,
 * separate from UI. Adding a lesson = adding a data file and registering it.
 *
 * IMPORT RULE for everything under src/content: use `import type` for types and
 * explicit `.ts` extensions for relative imports, so Node can load content
 * directly (scripts/verify-content runs every example through real Go).
 */
import type { ArchDesign, Md, VizSpec } from './viz.ts'
export type { Md } from './viz.ts'

/**
 * Md is a markdown subset rendered by src/components/Markdown.tsx:
 *  - paragraphs separated by a blank line
 *  - `inline code`, **bold**, *italic*, [link text](https://url)
 *  - bullet lists ("- item") and numbered lists ("1. item")
 *  - fenced code blocks ```go ... ``` (static, highlighted; NOT runnable)
 *  - "> " callout lines (rendered as a note)
 *  - "### " small headings
 *  - pipe tables: a "| a | b |" header row, a "|---|:---:|" separator row, then "| ... |" rows
 *    (write a literal pipe inside a cell as "\\|")
 * No HTML.
 */

export type SkillId =
  | 'fundamentals'
  | 'data-structures'
  | 'interfaces'
  | 'errors'
  | 'concurrency'
  | 'networking'
  | 'testing'
  | 'backend'
  | 'performance'
  | 'production'
  // Track B — system design
  | 'cs-foundations'
  | 'architecture'
  | 'databases'
  | 'distributed'
  | 'scalability'
  | 'cloud'
  | 'reliability'
  | 'security'
  | 'system-design'

export type Difficulty = 'easy' | 'medium' | 'hard'

/** A verified external resource. Only real, checked URLs. */
export interface Link {
  title: string
  url: string
  kind: 'official' | 'spec' | 'blog' | 'package' | 'tutorial' | 'repo' | 'video' | 'book'
  note?: string
}

/**
 * A Go program shown in a lesson. If `runnable`, it is a complete `package main`
 * program that the sandbox actually compiles and runs with Go 1.27.
 * If not runnable (needs network, files, a DB, or runs forever), say why in `notRunnableReason`.
 */
export interface CodeExample {
  code: string
  runnable: boolean
  notRunnableReason?: string
  /** Exact stdout the program prints (verified). Omit if nondeterministic. */
  expectedOutput?: string
  /** Set when output is nondeterministic (goroutine order, map order, time). */
  nondeterministic?: boolean
  /** Build and run with the race detector (`CGO_ENABLED=1 go run -race`); the playground starts with it on. */
  race?: true
  /**
   * With `race`: the program races on purpose. The expected outcome is exit status 66 with a
   * `WARNING: DATA RACE` report on stderr; stdout is still compared with `expectedOutput` when given.
   */
  expectRace?: true
  /** Optional filename to display, default main.go. */
  filename?: string
}

/** One step of the "step-by-step execution" walkthrough of the code example. */
export interface WalkStep {
  /** 1-based inclusive line range in the example code. */
  lines: [number, number]
  text: Md
}

export interface Mistake {
  title: string
  /** The incorrect code (snippet or program). */
  wrong?: string
  /** The corrected code. */
  right?: string
  /** What goes wrong and why (compile error text, runtime behavior...). */
  explanation: Md
}

// ----- Assessments --------------------------------------------------------

export interface McqQuestion {
  kind: 'mcq'
  prompt: Md
  code?: string
  options: string[]
  /** Index of the correct option. */
  answer: number
  explanation: Md
}
/** Predict the output: user types the exact stdout. Code must be runnable & deterministic. */
export interface PredictQuestion {
  kind: 'predict'
  prompt: Md
  code: string
  /** Exact expected stdout (compared after trimming trailing whitespace per line). */
  answer: string
  explanation: Md
}
/** Find the bug: user clicks the buggy line(s). */
export interface FindBugQuestion {
  kind: 'findbug'
  prompt: Md
  code: string
  /** 1-based line numbers; clicking any one of them counts as correct. */
  bugLines: number[]
  explanation: Md
}
export type Question = McqQuestion | PredictQuestion | FindBugQuestion

/**
 * How an exercise is graded by REAL Go execution in the sandbox.
 *  - output: run the program, compare stdout to `expected` (trailing whitespace trimmed).
 *  - test: user code is package main; `testCode` is a main_test.go (package main) run with `go test`.
 */
export type ExerciseCheck =
  | { type: 'output'; expected: string }
  /** `race`: graded with `go test -race` (CGO_ENABLED=1); a reported data race fails the test. */
  | { type: 'test'; testCode: string; race?: true }

export interface Exercise {
  id: string
  title: string
  kind: 'complete' | 'challenge' | 'debug'
  difficulty: Difficulty
  prompt: Md
  starter: string
  /** Reference solution; must pass `check`. Hidden until the learner asks after an attempt. */
  solution: string
  hints: string[]
  check: ExerciseCheck
  /** Shown in the UI as the expected result. */
  expectedOutputDescription?: Md
}

// ----- Lessons ------------------------------------------------------------

export interface Lesson {
  id: string // globally unique, kebab-case, e.g. "l1-variables-declaring"
  moduleId: string
  title: string
  minutes: number
  objectives: string[]
  skills: SkillId[]
  /** 1. Concept introduction (what it is, why Go has it, what problem it solves). */
  intro: Md
  /** 2. Real-world analogy. */
  analogy: Md
  /** 3. Visual explanation. */
  visual?: { spec: VizSpec; caption: Md }
  /** 4. How Go implements it (spec vs implementation clearly distinguished). */
  internals: Md
  /** Optional deeper material shown behind a "Go deeper" disclosure. */
  deepDive?: Md
  /** 5/6. Code example, editable & runnable in the playground. */
  example: CodeExample
  /** 7. Step-by-step execution of `example`. */
  walkthrough: WalkStep[]
  /** 8. Common mistakes. */
  mistakes: Mistake[]
  /** 9. Best practices (idiomatic Go). */
  bestPractices: Md[]
  /** 10. Knowledge check. */
  quiz: Question[]
  /** 11. Hands-on exercise(s). At least one. */
  exercises: Exercise[]
  /** 12. Summary takeaways. */
  summary: string[]
  /** 13. Further reading. */
  furtherReading: Link[]
  /** Glossary term ids referenced in this lesson. */
  glossary?: string[]

  // ---- Optional sections used by Track B (system design) lessons. ----------
  // Progression: intro (intuition) → visual → internals (technical fundamentals)
  // → architecture → tradeoffs → example/walkthrough (practical Go implementation)
  // → failureExperiment → production → mistakes → practices → quiz → exercises
  // → realWorld → summary → furtherReading.
  /** Additional visuals beyond `visual` (any lesson may use this). */
  moreVisuals?: { spec: VizSpec; caption: Md }[]
  /** Architecture diagram for the concept (usually kind 'arch'). */
  architecture?: { spec: VizSpec; caption: Md }
  /** When to choose what, and what it costs. Never a universal answer. */
  tradeoffs?: Md
  /** A guided failure experiment (usually a 'dist' / 'dblab' / 'scale' / 'cloud' spec) with what to try and observe. */
  failureExperiment?: { spec?: VizSpec; instructions: Md }
  /** Production considerations: operations, monitoring, cost, security. */
  production?: Md
  /** Real-world examples, with sources where claims are specific. */
  realWorld?: Md
  /** Explicit link to the Go track: lessons that teach the Go needed and how this concept maps to Go code. */
  goConnection?: { lessons: string[]; note: Md }

  /** "How to think about it": the mental model and reasoning habits behind this lesson. */
  thinking?: ThinkingGuide
}

/**
 * How an experienced engineer thinks about an idea. Shown as "How to think about it" on lessons
 * and "Think like an engineer" on stories. Plain words; no repetition of the lesson's own text.
 */
export interface ThinkingGuide {
  /** The one picture or principle to carry around, 1–3 sentences. */
  model: Md
  /** Questions to ask, in the order an expert asks them, when meeting this kind of problem. 3–6. */
  questions: string[]
  /** A short procedure for reasoning through a new problem of this kind. 3–6 steps. */
  approach: string[]
  /** Rules of thumb that are usually right (say when they are not). 2–5. */
  rulesOfThumb: string[]
  /** What newcomers tend to believe versus what is true. 1–3. */
  misconceptions?: { myth: string; reality: string }[]
  /** Ids from src/content/thinking/models.ts (the Thinking toolkit) this lesson uses. 1–3. */
  models?: string[]
}

/** A lesson listed in the roadmap. `ready` lessons have full content in the lesson registry. */
/**
 * The small, always-loaded part of a written lesson (generated into
 * src/content/generated/lesson-index.ts by scripts/gen-lesson-index.ts).
 * The full Lesson body is loaded on demand (src/content/loadLesson.ts).
 */
export interface LessonSummary {
  id: string
  title: string
  minutes: number
  skills: SkillId[]
  quizCount: number
  exerciseIds: string[]
  /** Glossary term ids, copied from Lesson.glossary (the single source of term -> lesson links). */
  glossary?: string[]
}

export interface LessonMeta {
  id: string
  title: string
  summary: string
  minutes: number
  status: 'ready' | 'planned'
}

export interface Module {
  id: string // e.g. "l1-m4-variables"
  number: number
  title: string
  summary: string
  concepts: string[]
  /** Module ids this builds on (drawn as dependencies in the roadmap). */
  dependsOn: string[]
  lessons: LessonMeta[]
}

export type TrackId = 'go' | 'sd' | 'prod'

export interface Level {
  id: string // "l1".."l7" (Go track), "b1".."b8" (system design track)
  /** Learning track; defaults to 'go' when omitted. */
  track?: TrackId
  number: number
  title: string
  goal: string
  objectives: string[]
  prerequisites: string[] // level ids
  estimatedHours: number
  completionCriteria: string[]
  modules: Module[]
  projectIds: string[]
  /** Honest status of the content in this level. */
  status: 'complete' | 'in-progress' | 'planned'
  /** For planned levels: how content will be implemented. */
  contentPlan?: Md
}

// ----- Projects ------------------------------------------------------------

export interface ProjectMilestone {
  id: string
  title: string
  description: Md
  /** Checklist items the learner ticks off. */
  tasks: string[]
  hint?: Md
}

export interface Project {
  id: string
  /** Track C (production system engineering) projects combine both tracks. Defaults to 'go'. */
  track?: TrackId
  /** For track 'prod': lesson ids from the system design track this project applies. */
  sdConcepts?: string[]
  title: string
  tier: 'beginner' | 'intermediate' | 'advanced' | 'professional'
  levelId: string
  summary: string
  description: Md
  learn: string[]
  requiredConcepts: string[] // module or lesson ids
  features: string[]
  architecture: Md
  folderStructure: string // plain text tree
  milestones: ProjectMilestone[]
  testing: string[]
  stretchGoals: string[]
  evaluation: string[]
  estimatedHours: number
}

// ----- Glossary & reference -----------------------------------------------

export interface GlossaryTerm {
  id: string
  term: string
  definition: Md
  /** Lessons that teach a term are derived from each Lesson's `glossary` field (lib/glossary.ts). */
  related?: string[]
  link?: string
}

export interface ReferenceSection {
  id: string
  title: string
  items: { title: string; code?: string; description?: Md }[]
}

// ----- Learning tracks -----------------------------------------------------

export interface Track {
  id: TrackId
  title: string
  short: string
  description: string
  /** Level ids in order (empty for 'prod', which is a project path). */
  levelIds: string[]
}

/** Track C: an ordered path of combined projects. */
export interface ProdStage {
  id: string
  title: string
  summary: Md
  /** Project ids (track 'prod') in order. */
  projectIds: string[]
  /** Recommended Go and system design lessons before this stage. */
  prerequisites: string[]
}

// ----- System design challenges ---------------------------------------------

/** A step where the learner writes their own answer first, then compares with the reference. */
export interface ChallengeStep {
  prompt: Md
  /** Hidden until the learner submits an answer for this step. */
  reference: Md
}

export interface DesignChallenge {
  id: string
  title: string
  tier: 'beginner' | 'intermediate' | 'advanced'
  summary: string
  /** 1. */ problem: Md
  /** 2. */ functional: string[]
  /** 3. */ nonFunctional: string[]
  /** 4. Questions the learner should ask; each answer revealed on demand. */
  clarifyingQuestions: { q: string; a: Md }[]
  /** 5. */ estimation: ChallengeStep
  /** 6. */ api: ChallengeStep
  /** 7. */ schema: ChallengeStep
  /** 8. Learner sketches in the architecture designer; reference is a design + explanation. */
  highLevel: { prompt: Md; reference: ArchDesign; explanation: Md }
  /** 9. */ lowLevel: ChallengeStep
  /** 10. */ scalability: ChallengeStep
  /** 11. */ reliability: ChallengeStep
  /** 12. */ security: ChallengeStep
  /** 13. */ cost: ChallengeStep
  /** 14. Self-assessment rubric. */
  evaluation: string[]
  /** Lessons (either track) that prepare for this challenge. */
  relatedLessons: string[]
  /** How you would build the core of it in Go. */
  goImplementation?: Md
}
