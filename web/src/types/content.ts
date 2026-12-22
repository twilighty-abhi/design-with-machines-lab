/**
 * Course content schema. Content lives in src/content as plain TypeScript data,
 * separate from UI. Adding a lesson = adding a data file and registering it.
 *
 * IMPORT RULE for everything under src/content: use `import type` for types and
 * explicit `.ts` extensions for relative imports, so Node can load content
 * directly (scripts/verify-content runs every example through real Go).
 */
import type { Md, VizSpec } from './viz.ts'
export type { Md } from './viz.ts'

/**
 * Md is a markdown subset rendered by src/components/Markdown.tsx:
 *  - paragraphs separated by a blank line
 *  - `inline code`, **bold**, *italic*, [link text](https://url)
 *  - bullet lists ("- item") and numbered lists ("1. item")
 *  - fenced code blocks ```go ... ``` (static, highlighted; NOT runnable)
 *  - "> " callout lines (rendered as a note)
 *  - "### " small headings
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
  | { type: 'test'; testCode: string }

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
}

/** A lesson listed in the roadmap. `ready` lessons have full content in the lesson registry. */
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

export interface Level {
  id: string // "l1".."l7"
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
  /** Lesson ids where it's taught. */
  lessons?: string[]
  related?: string[]
  link?: string
}

export interface ReferenceSection {
  id: string
  title: string
  items: { title: string; code?: string; description?: Md }[]
}
