import type { Lesson } from '../../../types/content.ts'
import { lesson as testingBasics } from './l3-testing-basics.ts'
import { lesson as testingCoverageExamples } from './l3-testing-coverage-examples.ts'
import { lesson as tableTests } from './l3-table-tests.ts'
import { lesson as tableTestsParallel } from './l3-table-tests-parallel.ts'
import { lesson as fixturesSetup } from './l3-fixtures-setup.ts'
import { lesson as fixturesGolden } from './l3-fixtures-golden.ts'
import { lesson as benchmarks } from './l3-benchmarks.ts'
import { lesson as benchmarksCompare } from './l3-benchmarks-compare.ts'
import { lesson as fuzzing } from './l3-fuzzing.ts'
import { lesson as diConstructor } from './l3-di-constructor.ts'
import { lesson as fakesMocks } from './l3-fakes-mocks.ts'
import { lesson as loggingLog } from './l3-logging-log.ts'
import { lesson as loggingPractice } from './l3-logging-practice.ts'
import { lesson as slogBasics } from './l3-slog-basics.ts'
import { lesson as slogAdvanced } from './l3-slog-advanced.ts'

// Level l3 modules 22–29 (issue #18), in curriculum order.
export const lessons: Lesson[] = [
  testingBasics,
  testingCoverageExamples,
  tableTests,
  tableTestsParallel,
  fixturesSetup,
  fixturesGolden,
  benchmarks,
  benchmarksCompare,
  fuzzing,
  diConstructor,
  fakesMocks,
  loggingLog,
  loggingPractice,
  slogBasics,
  slogAdvanced,
]
