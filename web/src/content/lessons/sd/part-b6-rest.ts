import type { Lesson } from '../../../types/content.ts'
import { lesson as l0 } from './b6/b6-linux-processes.ts'
import { lesson as l1 } from './b6/b6-linux-networking.ts'
import { lesson as l2 } from './b6/b6-cont-images.ts'
import { lesson as l3 } from './b6/b6-cont-networking.ts'
import { lesson as l4 } from './b6/b6-k8s-architecture.ts'
import { lesson as l5 } from './b6/b6-k8s-config-probes.ts'
import { lesson as l6 } from './b6/b6-traffic-reverse-proxies.ts'
import { lesson as l7 } from './b6/b6-traffic-ingress-gateways.ts'
import { lesson as l8 } from './b6/b6-traffic-service-discovery.ts'
import { lesson as l9 } from './b6/b6-delivery-cicd.ts'
import { lesson as l10 } from './b6/b6-delivery-strategies.ts'
import { lesson as l11 } from './b6/b6-iac-principles.ts'
import { lesson as l12 } from './b6/b6-iac-gitops.ts'
import { lesson as l13 } from './b6/b6-cloud-compute.ts'
import { lesson as l14 } from './b6/b6-cloud-storage.ts'
import { lesson as l15 } from './b6/b6-cloud-networking.ts'
import { lesson as l16 } from './b6/b6-cloud-managed-services.ts'

// Level b6 all remaining lessons (issue #12), in curriculum order.
// b6-cloud-containers and b6-cloud-kubernetes are registered elsewhere.
export const lessons: Lesson[] = [l0, l1, l2, l3, l4, l5, l6, l7, l8, l9, l10, l11, l12, l13, l14, l15, l16]
