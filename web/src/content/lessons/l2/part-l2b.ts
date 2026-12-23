import type { Lesson } from '../../../types/content.ts'
import { lesson as methodsDefinedTypes } from './l2-methods-defined-types.ts'
import { lesson as methodSets } from './l2-method-sets.ts'
import { lesson as methodValues } from './l2-method-values.ts'
import { lesson as packages } from './l2-packages.ts'
import { lesson as packagesInit } from './l2-packages-init.ts'
import { lesson as exportedIdentifiers } from './l2-exported-identifiers.ts'
import { lesson as internalPackages } from './l2-internal-packages.ts'
import { lesson as modulesDeps } from './l2-modules-deps.ts'
import { lesson as modulesVersions } from './l2-modules-versions.ts'
import { lesson as interfacesStdlib } from './l2-interfaces-stdlib.ts'
import { lesson as interfaceSatisfaction } from './l2-interface-satisfaction.ts'
import { lesson as interfaceDesign } from './l2-interface-design.ts'
import { lesson as interfaceNil } from './l2-interface-nil.ts'
import { lesson as anyLesson } from './l2-any.ts'

// Level 2 modules 13–19 (issue #2).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  methodsDefinedTypes,
  methodSets,
  methodValues,
  packages,
  packagesInit,
  exportedIdentifiers,
  internalPackages,
  modulesDeps,
  modulesVersions,
  interfacesStdlib,
  interfaceSatisfaction,
  interfaceDesign,
  interfaceNil,
  anyLesson,
]
