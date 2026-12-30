# AGENTS.md

Guidance for any coding agent (and human) working in this repo. CLAUDE.md points here.

## What this is
Design with Machines Lab (formerly Go Academy): a local, single-user, visual-first lab that teaches Go (Track A), system design
(Track B) and production engineering (Track C), plus step-through animated system stories (Stories). Specs: `docs/specs/01-go-academy.md`, `docs/specs/02-system-design-extension.md`.
Decisions: `DECISIONS.md`. Status & next steps: `docs/STATUS.md`.

## Layout
```
toolchain/go/        pinned Go 1.27.5 (gitignored; scripts/setup.sh downloads + verifies it)
server/              Go server: serves web/dist, POST /api/run (sandboxed real Go execution)
web/                 Vite + React + TS + Tailwind v4 SPA
  src/types/         content.ts, viz.ts            ← schema contracts (lead-owned)
  src/content/       course data: levels/, lessons/, stories/, projects.ts, glossary.ts, reference.ts
  src/viz/           visualizations; kit.tsx (shared), motion.tsx (shared animation), index.tsx (registry),
                     scene/ (isometric story engine)
  src/components/    UI building blocks (Markdown, CodeBlock, Editor, Quiz, Exercise...)
  src/pages/         routes: dashboard, roadmap, lesson, projects, glossary, reference, search, settings
  src/store/         zustand progress store (persisted)
  src/lib/           runner client, search index, SRS, utils
  scripts/           verify-content.ts (runs all content code through real Go)
docs/                specs, guides, design language, status
```

## Commands
```
scripts/setup.sh                         # download + verify Go toolchain, npm install
cd web && npm run dev                    # UI on :5190 (proxies /api → :8790)
cd server && ../toolchain/go/bin/go run . # API + static on :8790
cd web && npm run build                  # type-check + bundle to web/dist
cd web && npm run build:pages           # static GitHub Pages build to web/dist-pages (no runner; lib/site.ts)
cd web && node scripts/verify-content.ts [id-prefix]   # verify lesson code with real Go
cd web && node scripts/check-stories.ts [id-prefix]    # validate stories (schema, references, Go excerpts parse)
cd web && node scripts/gen-lesson-index.ts            # regenerate src/content/generated/* after adding or changing lessons (--check in CI)
cd web && npx tsc -b                                  # type-check app, vite config and web/scripts (tsconfig.scripts.json)
```
CI: `.github/workflows/ci.yml` (tsc, build, index check, lab tests, verify-content, `go test` for server and
examples, `-race`; the server job lifts Ubuntu's AppArmor userns restriction so bwrap works) and `links.yml`
(weekly, non-blocking link check). `pages.yml` publishes the static build to
https://twilighty-abhi.github.io/design-with-machines-lab/ on pushes to `main` that touch `web/`.

## Rules
- Stories: `src/content/stories/<id>.ts` exports `story` (contract: `src/types/story.ts`); the id, part and title must match `stories/catalog.ts`. Text is original; Go excerpts are not run, so each links a lesson that runs the idea for real. Scene authoring tips (projection, spacing, routing) are in the `SceneEntity` comments.
- Lesson loading: the app imports `src/content/catalog.ts` (no lesson bodies) and loads each lesson on demand via `src/content/loadLesson.ts`; only Node scripts import `src/content/index.ts`. A lesson must live in `src/content/lessons/<folder>/<lesson-id>.ts` and export `lesson`. After adding or editing lessons, projects or challenges, run `node scripts/gen-lesson-index.ts`.
- Bundle: every route in `App.tsx` is `React.lazy`. `catalog.ts` is the only always-loaded data (levels, the generated lesson/project index, tracks). Pages import the rest directly, so it ships with them: `projects-all.ts`, `challenges.ts`, `glossary-all.ts` (or `lib/glossary.ts`), `reference.ts`, `levels/plans.ts` (level `contentPlan`s). Don't import those from the shell (`Layout`, `lib/search.ts`, `lib/stats.ts`, `lib/course.ts`); search loads them lazily. `components/Editor.tsx` loads CodeMirror lazily.
- Glossary: a lesson's `glossary` field is the single source of term ↔ lesson links; terms have no `lessons` field. `lib/glossary.ts` derives term → lessons from the lesson index.
- Content: follow `docs/CONTENT-GUIDE.md`. Every code sample must pass `verify-content`. Never invent URLs,
  APIs or version facts. Distinguish spec guarantees from implementation details.
- Never mark content complete by hand; status is derived from the lesson registry.
- Visualizations: use `viz/kit.tsx`; declare fidelity (`exact` | `model`); support keyboard + reduced motion;
  never rely on color alone. Entity colors/shapes are fixed (docs/DESIGN.md, `index.css`).
- Simulations are labeled as simulations; real execution is labeled as real.
- Security: user code only ever runs through the sandbox in `server/`. Never exec user code directly.
- No dead buttons, no fake data.
- Git: small, focused Conventional Commits (`feat(viz): ...`, `content(l1): ...`, `fix(server): ...`).
  When several agents share the working tree, only the lead commits.

## Folder ownership during parallel work
| Area | Owner |
|---|---|
| `web/src/types`, `web/src/viz/kit.tsx`, `web/src/viz/index.tsx`, `web/src/content/index.ts`, `levels/l1.ts` | lead |
| `web/src/{components,pages,store,lib}`, `App.tsx`, `main.tsx` | lead |
| `server/`, `scripts/` (repo root) | runner agent |
| `web/src/viz/{Exec,Slice,Bits,Utf8,Toolchain,Expr,Flow}Viz.tsx` | viz agent A |
| `web/src/viz/{Map,Interface,Concurrency,Http,Gc,Db}Viz.tsx` | viz agent B |
| `web/src/content/lessons/l1/part-a.ts` + its lessons (modules 1–4) | content agent A |
| `web/src/content/lessons/l1/part-b.ts` + its lessons (modules 5–6) | content agent B |
| `web/src/content/lessons/l1/part-c.ts` + its lessons (modules 7–8) | content agent C |
| `web/src/content/levels/l2..l7.ts`, `projects.ts`, `glossary.ts`, `reference.ts`, `lessons/extra.ts` | curriculum agent |

## Track B ownership (spec 02)
| Area | Owner |
|---|---|
| `web/src/types/*`, `content/index.ts`, `content/levels/b1.ts`, `viz/index.tsx`, pages/components/store | lead |
| `web/src/labs/arch/` (designer, ArchViz, validator, Page) | arch agent |
| `web/src/labs/dist/` | distributed-systems agent |
| `web/src/labs/dblab/` | database-lab agent |
| `web/src/labs/scale/` (ScaleViz, ConceptViz, Page) | scalability agent |
| `web/src/labs/cloud/` (CloudViz, NetViz, Page) | cloud agent |
| `content/levels/b2..b8.ts`, `tracks.ts`, `challenges.ts`, `projects-prod.ts`, `glossary-sd.ts` | SD curriculum agent |
| `content/lessons/sd/b1/`, `part-b1.ts` | SD content agent 1 |
| `content/lessons/sd/b3/`, `b4/`, `part-b34.ts` | SD content agent 2 |
| `content/lessons/sd/b2/`, `b5/`, `b8/`, `part-b258.ts` | SD content agent 3 |
| `content/lessons/sd/b6/`, `b7/`, `part-b67.ts` | SD content agent 4 |
