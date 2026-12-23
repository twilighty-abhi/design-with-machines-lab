import type { Lesson } from '../../../types/content.ts'
import { lesson as authz } from './l5-authz.ts'
import { lesson as passwordHashing } from './l5-password-hashing.ts'
import { lesson as sqlSchema } from './l5-sql-schema.ts'
import { lesson as sqlQueries } from './l5-sql-queries.ts'
import { lesson as postgresql } from './l5-postgresql.ts'
import { lesson as dbBasics } from './l5-database-sql-basics.ts'
import { lesson as dbPitfalls } from './l5-database-sql-pitfalls.ts'
import { lesson as drivers } from './l5-drivers.ts'
import { lesson as pooling } from './l5-connection-pooling.ts'
import { lesson as transactions } from './l5-transactions.ts'
import { lesson as isolation } from './l5-isolation.ts'
import { lesson as migrations } from './l5-migrations.ts'
import { lesson as repository } from './l5-repository.ts'

// Level l5 modules 11–20 (issue #20).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  authz,
  passwordHashing,
  sqlSchema,
  sqlQueries,
  postgresql,
  dbBasics,
  dbPitfalls,
  drivers,
  pooling,
  transactions,
  isolation,
  migrations,
  repository,
]
