import type { Lesson } from '../../../types/content.ts'
import { lesson as genericMethods } from './l6-generic-methods.ts'
import { lesson as genericsAdvancedConstraints } from './l6-generics-advanced-constraints.ts'
import { lesson as genericsImplementation } from './l6-generics-implementation.ts'
import { lesson as concurrencyContention } from './l6-concurrency-contention.ts'
import { lesson as concurrencyLockFree } from './l6-concurrency-lock-free.ts'
import { lesson as concurrencyPoolMapUnique } from './l6-concurrency-pool-map-unique.ts'
import { lesson as plugins } from './l6-plugins.ts'
import { lesson as toolingAst } from './l6-tooling-ast.ts'
import { lesson as toolingAnalyzers } from './l6-tooling-analyzers.ts'
import { lesson as toolingGoFix } from './l6-tooling-go-fix.ts'
import { lesson as cliFlagsSubcommands } from './l6-cli-flags-subcommands.ts'
import { lesson as cliUnixCitizen } from './l6-cli-unix-citizen.ts'
import { lesson as codegenGoGenerate } from './l6-codegen-go-generate.ts'
import { lesson as codegenWriting } from './l6-codegen-writing.ts'

// Level l6 modules 25–30 (issue #25).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  genericMethods,
  genericsAdvancedConstraints,
  genericsImplementation,
  concurrencyContention,
  concurrencyLockFree,
  concurrencyPoolMapUnique,
  plugins,
  toolingAst,
  toolingAnalyzers,
  toolingGoFix,
  cliFlagsSubcommands,
  cliUnixCitizen,
  codegenGoGenerate,
  codegenWriting,
]
