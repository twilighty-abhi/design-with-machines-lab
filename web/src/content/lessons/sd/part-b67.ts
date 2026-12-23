import type { Lesson } from '../../../types/content.ts'
import { lesson as containers } from './b6/b6-cloud-containers.ts'
import { lesson as kubernetes } from './b6/b6-cloud-kubernetes.ts'
import { lesson as resilience } from './b7/b7-rel-resilience-patterns.ts'
import { lesson as observability } from './b7/b7-rel-observability-slos.ts'

// Registry for Levels B6 (cloud) and B7 (reliability) system design lessons, in curriculum order.
export const lessons: Lesson[] = [containers, kubernetes, resilience, observability]
