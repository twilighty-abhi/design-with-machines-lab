import type { Lesson } from '../../../types/content.ts'
import { lesson as bulkheadsDegradation } from './b7/b7-res-bulkheads-degradation.ts'
import { lesson as redundancyFailover } from './b7/b7-res-redundancy-failover.ts'
import { lesson as opentelemetry } from './b7/b7-obs-opentelemetry.ts'
import { lesson as alerting } from './b7/b7-obs-alerting.ts'
import { lesson as errorBudgets } from './b7/b7-ops-error-budgets.ts'
import { lesson as incidentResponse } from './b7/b7-ops-incident-response.ts'
import { lesson as disasterRecovery } from './b7/b7-ops-disaster-recovery.ts'
import { lesson as chaosEngineering } from './b7/b7-chaos-engineering.ts'
import { lesson as gameDays } from './b7/b7-chaos-game-days.ts'
import { lesson as sessionsJwt } from './b7/b7-sec-sessions-jwt.ts'
import { lesson as oauthOidc } from './b7/b7-sec-oauth-oidc.ts'
import { lesson as authzModels } from './b7/b7-sec-authz-models.ts'
import { lesson as secrets } from './b7/b7-sec-secrets.ts'
import { lesson as tlsMtls } from './b7/b7-sec-tls-mtls.ts'
import { lesson as threatModeling } from './b7/b7-sec-threat-modeling.ts'
import { lesson as owaspApi } from './b7/b7-sec-owasp-api.ts'
import { lesson as supplyChain } from './b7/b7-sec-supply-chain.ts'

// Level b7 all remaining lessons (issue #13), in curriculum order.
export const lessons: Lesson[] = [
  bulkheadsDegradation,
  redundancyFailover,
  opentelemetry,
  alerting,
  errorBudgets,
  incidentResponse,
  disasterRecovery,
  chaosEngineering,
  gameDays,
  sessionsJwt,
  oauthOidc,
  authzModels,
  secrets,
  tlsMtls,
  threatModeling,
  owaspApi,
  supplyChain,
]
