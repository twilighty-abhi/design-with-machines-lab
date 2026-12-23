import type { Lesson } from '../../../types/content.ts'
import { lesson as c1 } from './l7-logging-production.ts'
import { lesson as c2 } from './l7-docker-basics.ts'
import { lesson as c3 } from './l7-docker-multistage.ts'
import { lesson as c4 } from './l7-container-images.ts'
import { lesson as c5 } from './l7-container-runtime-tuning.ts'
import { lesson as c6 } from './l7-k8s-deploying.ts'
import { lesson as c7 } from './l7-k8s-probes-shutdown.ts'
import { lesson as c8 } from './l7-cicd-pipeline.ts'
import { lesson as c9 } from './l7-cicd-delivery.ts'
import { lesson as c10 } from './l7-github-actions-ci.ts'
import { lesson as c11 } from './l7-github-actions-release.ts'
import { lesson as c12 } from './l7-security-web.ts'
import { lesson as c13 } from './l7-security-crypto.ts'
import { lesson as c14 } from './l7-govulncheck.ts'
import { lesson as c15 } from './l7-dependency-hygiene.ts'

// Level l7 modules 15–22 (issue #28).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  c1,
  c2,
  c3,
  c4,
  c5,
  c6,
  c7,
  c8,
  c9,
  c10,
  c11,
  c12,
  c13,
  c14,
  c15,
]
