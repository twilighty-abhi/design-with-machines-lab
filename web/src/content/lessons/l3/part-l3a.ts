import type { Lesson } from '../../../types/content.ts'
// imports: modules 1–2
import { lesson as l3ProjectLayout } from './l3-project-layout.ts'
import { lesson as l3ProjectMain } from './l3-project-main.ts'
import { lesson as l3PackageNaming } from './l3-package-naming.ts'
import { lesson as l3PackageApi } from './l3-package-api.ts'
// imports: modules 3–4
import { lesson as l3DepsUpgrading } from './l3-deps-upgrading.ts'
import { lesson as l3DepsWorkspacesTools } from './l3-deps-workspaces-tools.ts'
import { lesson as l3StdlibMap } from './l3-stdlib-map.ts'
import { lesson as l3StdlibReadingDocs } from './l3-stdlib-reading-docs.ts'
// imports: modules 5–6
import { lesson as l3FilesOpenClose } from './l3-files-open-close.ts'
import { lesson as l3FilesPathsDirs } from './l3-files-paths-dirs.ts'
import { lesson as l3FilesFsEmbed } from './l3-files-fs-embed.ts'
import { lesson as l3IoReadersWriters } from './l3-io-readers-writers.ts'
import { lesson as l3IoBufio } from './l3-io-bufio.ts'
import { lesson as l3IoSafeWrites } from './l3-io-safe-writes.ts'
// imports: modules 7–8
import { lesson as l3JsonBasics } from './l3-json-basics.ts'
import { lesson as l3JsonStreamingCustom } from './l3-json-streaming-custom.ts'
import { lesson as l3JsonV2 } from './l3-json-v2.ts'
import { lesson as l3Csv } from './l3-csv.ts'

// Level l3 modules 1–8 (issue #15).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  // lessons: modules 1–2
  l3ProjectLayout,
  l3ProjectMain,
  l3PackageNaming,
  l3PackageApi,
  // lessons: modules 3–4
  l3DepsUpgrading,
  l3DepsWorkspacesTools,
  l3StdlibMap,
  l3StdlibReadingDocs,
  // lessons: modules 5–6
  l3FilesOpenClose,
  l3FilesPathsDirs,
  l3FilesFsEmbed,
  l3IoReadersWriters,
  l3IoBufio,
  l3IoSafeWrites,
  // lessons: modules 7–8
  l3JsonBasics,
  l3JsonStreamingCustom,
  l3JsonV2,
  l3Csv,
]
