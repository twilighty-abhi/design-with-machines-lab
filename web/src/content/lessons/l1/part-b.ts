import type { Lesson } from '../../../types/content.ts'
import { lesson as typesNumbers } from './l1-types-numbers.ts'
import { lesson as typesStrings } from './l1-types-strings.ts'
import { lesson as typesBoolConversion } from './l1-types-bool-conversion.ts'
import { lesson as typesAliases } from './l1-types-aliases.ts'
import { lesson as opsArith } from './l1-ops-arith.ts'
import { lesson as opsLogic } from './l1-ops-logic.ts'
import { lesson as opsBitwise } from './l1-ops-bitwise.ts'

// Level 1, modules 5–6 (data types, operators), in roadmap order.
export const lessons: Lesson[] = [typesNumbers, typesStrings, typesBoolConversion, typesAliases, opsArith, opsLogic, opsBitwise]
