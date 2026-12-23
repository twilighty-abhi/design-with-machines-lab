import type { Lesson } from '../../../types/content.ts'
import { lesson as httpArchitecture } from './l5-http-architecture.ts'
import { lesson as restResources } from './l5-rest-resources.ts'
import { lesson as restConventions } from './l5-rest-conventions.ts'
import { lesson as netHttpHandlers } from './l5-net-http-handlers.ts'
import { lesson as netHttpServerConfig } from './l5-net-http-server-config.ts'
import { lesson as routingServemux } from './l5-routing-servemux.ts'
import { lesson as routingRouters } from './l5-routing-routers.ts'
import { lesson as requestInput } from './l5-request-input.ts'
import { lesson as requestJson } from './l5-request-json.ts'
import { lesson as responsesJson } from './l5-responses-json.ts'
import { lesson as responsesStreaming } from './l5-responses-streaming.ts'
import { lesson as middlewareEssentials } from './l5-middleware-essentials.ts'
import { lesson as middlewareResponseWrapping } from './l5-middleware-response-wrapping.ts'
import { lesson as validation } from './l5-validation.ts'
import { lesson as authnBasics } from './l5-authn-basics.ts'
import { lesson as authnMiddleware } from './l5-authn-middleware.ts'
import { lesson as sessions } from './l5-sessions.ts'
import { lesson as jwt } from './l5-jwt.ts'

// Level l5 modules 1–10 (issue #19).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  httpArchitecture,
  restResources,
  restConventions,
  netHttpHandlers,
  netHttpServerConfig,
  routingServemux,
  routingRouters,
  requestInput,
  requestJson,
  responsesJson,
  responsesStreaming,
  middlewareEssentials,
  middlewareResponseWrapping,
  validation,
  authnBasics,
  authnMiddleware,
  sessions,
  jwt,
]
