import type { Lesson } from '../../../types/content.ts'
import { lesson as introWhatIsGo } from './l1-intro-what-is-go.ts'
import { lesson as introCompiled } from './l1-intro-compiled.ts'
import { lesson as setupInstall } from './l1-setup-install.ts'
import { lesson as setupModules } from './l1-setup-modules.ts'
import { lesson as setupCommands } from './l1-setup-commands.ts'
import { lesson as firstHello } from './l1-first-hello.ts'
import { lesson as firstFmt } from './l1-first-fmt.ts'
import { lesson as firstExecution } from './l1-first-execution.ts'
import { lesson as varsDeclaring } from './l1-vars-declaring.ts'
import { lesson as varsZeroValues } from './l1-vars-zero-values.ts'
import { lesson as varsConstants } from './l1-vars-constants.ts'
import { lesson as varsScope } from './l1-vars-scope.ts'

// Level 1, modules 1–4 (intro, setup, first program, variables), in roadmap order.
export const lessons: Lesson[] = [
  introWhatIsGo,
  introCompiled,
  setupInstall,
  setupModules,
  setupCommands,
  firstHello,
  firstFmt,
  firstExecution,
  varsDeclaring,
  varsZeroValues,
  varsConstants,
  varsScope,
]
