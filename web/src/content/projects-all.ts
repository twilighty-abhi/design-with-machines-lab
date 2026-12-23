/** Every project (Go track and production track), with `track` defaulted. Loaded lazily by the app. */
import type { Project } from '../types/content.ts'
import { projects as goProjects } from './projects.ts'
import { prodProjects } from './projects-prod.ts'

export const projects: Project[] = [...goProjects.map((p) => ({ ...p, track: p.track ?? ('go' as const) })), ...prodProjects]
