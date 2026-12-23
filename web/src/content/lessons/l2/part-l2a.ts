import type { Lesson } from '../../../types/content.ts'
import { lesson as l2Arrays } from './l2-arrays.ts'
import { lesson as l2ArraysWhen } from './l2-arrays-when.ts'
import { lesson as l2SlicesPackage } from './l2-slices-package.ts'
import { lesson as l2SlicesFunctions } from './l2-slices-functions.ts'
import { lesson as l2LenCapReslicing } from './l2-len-cap-reslicing.ts'
import { lesson as l2LenCapPrealloc } from './l2-len-cap-prealloc.ts'
import { lesson as l2AppendAliasing } from './l2-append-aliasing.ts'
import { lesson as l2CopyCloneEdit } from './l2-copy-clone-edit.ts'
import { lesson as l2MapsIdioms } from './l2-maps-idioms.ts'
import { lesson as l2MapsReference } from './l2-maps-reference.ts'
import { lesson as l2StructsConstructors } from './l2-structs-constructors.ts'
import { lesson as l2NestedStructs } from './l2-nested-structs.ts'
import { lesson as l2NestedCopying } from './l2-nested-copying.ts'
import { lesson as l2StructTags } from './l2-struct-tags.ts'
import { lesson as l2PointersNewEscape } from './l2-pointers-new-escape.ts'
import { lesson as l2ReceiversChoosing } from './l2-receivers-choosing.ts'
import { lesson as l2ValueVsPointer } from './l2-value-vs-pointer.ts'
import { lesson as l2CopySafety } from './l2-copy-safety.ts'

// Level 2 modules 1–12 (issue #1).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  l2Arrays,
  l2ArraysWhen,
  l2SlicesPackage,
  l2SlicesFunctions,
  l2LenCapReslicing,
  l2LenCapPrealloc,
  l2AppendAliasing,
  l2CopyCloneEdit,
  l2MapsIdioms,
  l2MapsReference,
  l2StructsConstructors,
  l2NestedStructs,
  l2NestedCopying,
  l2StructTags,
  l2PointersNewEscape,
  l2ReceiversChoosing,
  l2ValueVsPointer,
  l2CopySafety,
]
