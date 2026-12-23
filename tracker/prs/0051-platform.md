---
id: 51
title: "Bundle splitting, scripts type-check, glossary single source, CI workflow"
status: merged
branch: content/platform
base: main
closes: [42]
merge_commit: 55047ea
---

## Summary
- **Bundle.** Every route is `React.lazy`. The entry chunk now carries only the shell and a slim catalog.
  Projects, challenges, the glossary, reference data and level content plans ship with the pages that use them.
  CodeMirror loads when the first editor renders.
- **`web/scripts/` type-check.** A new `tsconfig.scripts.json` is referenced from `tsconfig.json`, so `tsc -b` (and `npm run build`) cover the scripts. There were no errors to fix.
- **Glossary single source.** A lesson's `glossary` field is the only record of which lessons teach a term. Glossary terms no longer have a `lessons` field. `lib/glossary.ts` derives term → lessons from the generated lesson index.
- **CI.** `.github/workflows/ci.yml` and a separate weekly, non-blocking `links.yml`. Both validated with actionlint 1.7.12.
- **Smoke test.** It now waits for lazy pages. New checks: the dashboard requests no page-only chunks, CodeMirror loads, the lesson terms panel works, glossary terms link to their lessons, and search finds lazily loaded challenges.

## Bundle sizes (`npm run build`, run under the lock)
| | before | after |
|---|---|---|
| entry `index-*.js` | 2,360.41 kB / 762.08 kB gzip | **630.90 kB / 180.80 kB gzip** |
| `generated/lesson-index.ts` source | 329 KB | 153 KB (objectives dropped; project index and challenge ids added) |

The new lazy chunks, each loaded only by its page and by search:

| Chunk | Size | Gzip |
|---|---|---|
| `CodeEditor` | 453.9 kB | 149.0 kB |
| `projects-all` | 279.3 kB | 96.0 kB |
| `glossary-all` | 250.2 kB | 84.9 kB |
| `challenges` | 243.0 kB | 88.2 kB |
| `plans` | 36.4 kB | 14.0 kB |
| `reference` | 28.0 kB | 11.5 kB |

Each page is its own chunk; the largest is `LessonPage` at 25 kB. `lesson-search` (2.26 MB) is unchanged and still loads on first search.

## What changed
- `src/App.tsx`: every page is lazy.
- `pages/Misc.tsx` is split into `Review`, `Glossary`, `Reference`, `SearchPage`, `Gallery` (the `/lab` page), `PlaygroundPage`, `Settings`, `NotFound` and `useHashScroll.ts`.
- `content/catalog.ts` exports levels, tracks, prodStages, `lessonIndex`, `projectIndex` and `challengeIds`.
  - It uses a namespace import of the generated file, so `gen-lesson-index.ts` can still load a stale index.
- New lazy data modules:
  - `content/projects-all.ts` (the merged project list);
  - `content/glossary-all.ts`;
  - `content/levels/plans.ts` (every level's `contentPlan`, moved out of `levels/*.ts` unchanged; verified byte-equal).
- `content/index.ts` (for Node scripts):
  - re-exports projects, glossary, challenges and reference;
  - re-attaches `contentPlan` to `levels`, so `check-links` still scans the plans.
- `scripts/gen-lesson-index.ts`:
  - `LessonSummary` no longer includes `objectives`;
  - new outputs `projectIndex` (id, title, track, tier, levelId, estimatedHours) and `challengeIds`;
  - fails on unknown lesson glossary ids.
- `lib/search.ts`:
  - level, module and lesson hits are available immediately;
  - projects, challenges, glossary and reference load with the lesson corpus the first time search is used;
  - a glossary hit's subtitle names a lesson that teaches the term.
- `lib/stats.ts`, `Dashboard.tsx` and `Roadmap.tsx` use `projectIndex` and `challengeIds`.
  - The dashboard's "Current objectives" card loads the objectives from the lesson body. That is the lesson the learner opens next.
  - The roadmap loads `plans.ts` only for a level that still has planned lessons, which is none today.
- `components/Editor.tsx` is now a lazy wrapper. It shows a read-only `<pre>` until CodeMirror arrives. The CodeMirror implementation moved to `components/CodeEditor.tsx` (git mv), and the props are unchanged.
- `LessonPage` terms panel: terms come from `lesson.glossary` only; definitions load lazily.
- `Glossary` page: links come from the derived mapping, and hash scrolling waits for the lazy glossary.

## Changes outside my files (kept minimal; please check at merge)
- **Generated files are NOT committed, per the brief, but the format changed.** Branch HEAD will not type-check or build until someone runs `cd web && node scripts/gen-lesson-index.ts`.
  - The lead regenerates at merge anyway.
  - The generator runs fine against the stale file.
- **Lesson `glossary` fields (18 lessons; review agents edit these files).** This is a mechanical append. No other fields changed. Each added id was previously listed in that term's `lessons`:
  - l1-types-strings +basic-types, len-and-cap
  - l1-flow-range +array, slice
  - b2-api-versioning-evolution +sd-protobuf
  - b2-comm-sync-async +sd-pub-sub
  - b5-async-kafka-rabbitmq +sd-pub-sub
  - b3-db-mvcc-locking +sd-lost-update
  - b8-design-search-autocomplete +sd-inverted-index
  - b5-scale-caching +sd-read-through, sd-write-through, sd-cache-hit-ratio
  - b3-db-replication-sharding +sd-leader-follower
  - b8-design-payments +sd-exactly-once
  - b6-k8s-config-probes +sd-health-check, sd-cgroup
  - b2-ops-stateless-disposable +sd-connection-draining
  - b5-scale-queues-backpressure +sd-competing-consumers
  - b7-rel-observability-slos +sd-red-method, sd-cardinality, sd-sla
  - b6-traffic-service-discovery +sd-sidecar
  - b7-res-redundancy-failover +sd-spof
  - b7-rel-resilience-patterns +sd-cascading-failure
  - b7-res-bulkheads-degradation +sd-cascading-failure
- **Glossary files:** every `glossary.ts` and `glossary-sd.ts` `lessons:` line is removed (72 + 268), and their header comments are updated.
- **`types/content.ts`** (lead-owned; `race` also edits it):
  - `LessonSummary.objectives` is removed;
  - `GlossaryTerm.lessons` is removed, so any reintroduction fails tsc.
- **`levels/*.ts`:** only the `contentPlan` field is removed, from 13 files. B1 and L1 had none.
- **`components/Editor.tsx` → `CodeEditor.tsx`:** the `race` chunk edits `Playground`/`ExerciseCard`, which still import `Editor` from `./Editor.tsx` with the same props.
- **`pages/Misc.tsx` is deleted.** If `viz-go` or `viz-sd` added a gallery import to it, move that import to `pages/Gallery.tsx`.

## Verification
- `flock .tsc.lock npx tsc -b` (now includes `web/scripts`): clean.
- `flock .tsc.lock npm run build`: OK. Sizes are above.
- `node scripts/gen-lesson-index.ts --check`: 487 lessons, 0 problems, after regenerating locally.
- `verify-content` for each of the 18 changed lessons: 0 failures, 0 warnings. The global glossary-id checks run on every invocation.
- Lab engine tests (`web/src/labs/*/*.test.ts`, `viz/c/sim.test.ts`): all pass.
- `server`:
  - `go vet` and `go test -count=1` pass;
  - `go test -race` passes;
  - the first non-race run hit a 30 s compile timeout at load average 93; a rerun passed.
- `examples/test.sh`: pass.
- `actionlint` 1.7.12 (release binary, sha256 checked) on both workflows: clean. shellcheck isn't installed locally, so `run:` scripts were not shellchecked.
- Action tags were checked against the GitHub API: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6`.
- Browser smoke test (`scripts/smoke.mjs`) against my own server on :8794 built from this worktree: every check PASS, no browser errors.

## CI notes
- **Toolchain:** `scripts/setup.sh` installs the pinned, sha256-checked go1.27.5 (cached by version) and runs `npm ci`. Node is 22.
- **Jobs:**
  - `web`: tsc, vite build, `gen-lesson-index --check`, lab tests;
  - `content`: the full `verify-content`, with its Go cache under `.cache/verify` cached;
  - `server`: `go vet` and `go test` for the server, `examples/test.sh`, then `-race` for the server and every example module.
- **bwrap needs unprivileged user namespaces.** Ubuntu 24.04 runners block them with AppArmor, so the server job installs bubblewrap and runs `sysctl kernel.apparmor_restrict_unprivileged_userns=0` on the throwaway VM.
  - The server tests fail rather than skip without a working sandbox.
  - On a runner without sudo or user namespaces they cannot pass.
- **Race mode:** gcc is preinstalled on the runners, and the `race` chunk's tests live in `server/`, so the same steps cover them.
- **Links:** `links.yml` runs check-links weekly and on demand. It is network-flaky, so it is not a merge gate.
- Not yet run on GitHub: the repo is not pushed.

## Follow-ups
- Module `concepts`/`summary` (~55 KB raw) and lesson-meta summaries are still eager: the command-palette search indexes them, and the planned-lesson page shows them. Moving them would mean restructuring every `levels/*.ts`.
- `tsBuildInfoFile` points into `node_modules/.tmp`, which is a symlink shared by every worktree. It is correct, because tsc re-hashes, but worktrees overwrite each other's incremental state. Consider a worktree-local path.
- The `lesson-search` corpus (2.26 MB) could be split per track or trimmed.
