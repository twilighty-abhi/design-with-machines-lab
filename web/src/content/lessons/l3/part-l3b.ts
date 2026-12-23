import type { Lesson } from '../../../types/content.ts'
import { lesson as httpProtocol } from './l3-http-protocol.ts'
import { lesson as httpClientBasics } from './l3-http-client-basics.ts'
import { lesson as httpClientProduction } from './l3-http-client-production.ts'
import { lesson as httpHandlers } from './l3-http-handlers.ts'

// Level l3 modules 9–14 (issue #16).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  httpProtocol,
  httpClientBasics,
  httpClientProduction,
  httpHandlers,
]
