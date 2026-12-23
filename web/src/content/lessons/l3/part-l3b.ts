import type { Lesson } from '../../../types/content.ts'
import { lesson as httpProtocol } from './l3-http-protocol.ts'
import { lesson as httpClientBasics } from './l3-http-client-basics.ts'
import { lesson as httpClientProduction } from './l3-http-client-production.ts'
import { lesson as httpHandlers } from './l3-http-handlers.ts'
import { lesson as httpServerConfig } from './l3-http-server-config.ts'
import { lesson as httpTestingHandlers } from './l3-http-testing-handlers.ts'
import { lesson as routingPatterns } from './l3-routing-patterns.ts'
import { lesson as routingPrecedence } from './l3-routing-precedence.ts'
import { lesson as middlewarePattern } from './l3-middleware-pattern.ts'
import { lesson as middlewareCommon } from './l3-middleware-common.ts'
import { lesson as contextBasics } from './l3-context-basics.ts'
import { lesson as contextHttp } from './l3-context-http.ts'

// Level l3 modules 9–14 (issue #16).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  httpProtocol,
  httpClientBasics,
  httpClientProduction,
  httpHandlers,
  httpServerConfig,
  httpTestingHandlers,
  routingPatterns,
  routingPrecedence,
  middlewarePattern,
  middlewareCommon,
  contextBasics,
  contextHttp,
]
