import type { Lesson } from '../../types/content.ts'
import { lesson as l2SlicesBasics } from './l2/l2-slices-basics.ts'
import { lesson as l2SlicesInternals } from './l2/l2-slices-internals.ts'
import { lesson as l2Maps } from './l2/l2-maps.ts'
import { lesson as l2Structs } from './l2/l2-structs.ts'
import { lesson as l2Pointers } from './l2/l2-pointers.ts'
import { lesson as l2Methods } from './l2/l2-methods-receivers.ts'
import { lesson as l2Interfaces } from './l2/l2-interfaces.ts'
import { lesson as l2Errors } from './l2/l2-errors.ts'
// Full lessons beyond Level 1 (Levels 2+). Import each lesson file (with .ts extension) and list it here.
export const lessons: Lesson[] = [l2SlicesBasics, l2SlicesInternals, l2Maps, l2Structs, l2Pointers, l2Methods, l2Interfaces, l2Errors]
