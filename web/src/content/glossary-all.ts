/** The whole glossary (Go terms, then system design terms). Loaded lazily by the app. */
import type { GlossaryTerm } from '../types/content.ts'
import { glossary as goGlossary } from './glossary.ts'
import { glossarySd } from './glossary-sd.ts'

export const glossary: GlossaryTerm[] = [...goGlossary, ...glossarySd]
