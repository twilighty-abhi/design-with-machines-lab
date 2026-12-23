import type { Lesson } from '../../../types/content.ts'
import { lesson as lesson1 } from './l4-processes-threads.ts'
import { lesson as lesson2 } from './l4-concurrency-vs-parallelism.ts'
import { lesson as lesson3 } from './l4-csp-philosophy.ts'
import { lesson as lesson4 } from './l4-goroutines-intro.ts'
import { lesson as lesson5 } from './l4-goroutines-closures.ts'
import { lesson as lesson6 } from './l4-goroutine-stacks.ts'
import { lesson as lesson7 } from './l4-goroutine-blocking.ts'
import { lesson as lesson8 } from './l4-scheduler-gmp.ts'
import { lesson as lesson9 } from './l4-scheduler-preemption.ts'
import { lesson as lesson10 } from './l4-gomaxprocs.ts'
import { lesson as lesson11 } from './l4-channels-intro.ts'
import { lesson as lesson12 } from './l4-channels-ownership.ts'
import { lesson as lesson13 } from './l4-unbuffered-channels.ts'
import { lesson as lesson14 } from './l4-buffered-channels.ts'
import { lesson as lesson15 } from './l4-send-receive-rules.ts'
import { lesson as lesson16 } from './l4-closing-channels.ts'
import { lesson as lesson17 } from './l4-done-channels.ts'

// Level 4 modules 1–10 (issue #4).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  lesson1, // l4-processes-threads
  lesson2, // l4-concurrency-vs-parallelism
  lesson3, // l4-csp-philosophy
  lesson4, // l4-goroutines-intro
  lesson5, // l4-goroutines-closures
  lesson6, // l4-goroutine-stacks
  lesson7, // l4-goroutine-blocking
  lesson8, // l4-scheduler-gmp
  lesson9, // l4-scheduler-preemption
  lesson10, // l4-gomaxprocs
  lesson11, // l4-channels-intro
  lesson12, // l4-channels-ownership
  lesson13, // l4-unbuffered-channels
  lesson14, // l4-buffered-channels
  lesson15, // l4-send-receive-rules
  lesson16, // l4-closing-channels
  lesson17, // l4-done-channels
]
