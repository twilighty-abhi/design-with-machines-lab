# AGENTS.md

Guidance for any coding agent (and human) working in this repo. CLAUDE.md points here.

## What this is
Design with Machines Lab (formerly Go Academy): a local, single-user, visual-first lab that teaches Go (Track A),
system design (Track B) and production engineering (Track C). Beside the 487 lessons it has interactive content
rendered by one isometric scene engine: **Stories** (88 step-through animated stories), **Practice** (incidents,
spot puzzles, drills, quick checks), **Blueprints** (architectures grown stage by stage), **Cheatsheets** and the
**Thinking toolkit** (31 mental models; every lesson and story has a "how to think" guide).
Specs: `docs/specs/01-go-academy.md`, `docs/specs/02-system-design-extension.md`.
Decisions: `DECISIONS.md` (D-022 to D-031 cover the interactive content, motion, brand, hosting and parallel work).
Status & next steps: `docs/STATUS.md`. Building, releasing and deploying: `docs/OPERATIONS.md`.
Writing stories, practice, blueprints, cheatsheets and thinking guides: `docs/INTERACTIVE-CONTENT-GUIDE.md`.

## Layout
```
toolchain/go/        pinned Go 1.27.5 (gitignored; scripts/setup.sh downloads + verifies it)
server/              Go server: serves web/dist, POST /api/run (sandboxed real Go execution)
web/                 Vite + React + TS + Tailwind v4 SPA
  src/types/         schema contracts (lead-owned): content.ts (lessons + ThinkingGuide), viz.ts, story.ts,
                     practice.ts, blueprint.ts, cheatsheet.ts, thinking.ts
  src/content/       course data: levels/, lessons/, projects*.ts, glossary*.ts, reference.ts, challenges.ts,
                     stories/ (catalog.ts + one file per story), practice/, blueprints/, cheatsheets/,
                     thinking/ (ids.ts fixed model ids, models.ts); each folder has a lazy load.ts
  src/viz/           visualizations; kit.tsx (shared stepper/frame), motion.tsx (shared animation primitives),
                     index.tsx (registry), scene/ (isometric engine: engine.ts, iso.ts, glyphs.ts, packets.ts,
                     SceneStage.tsx, Player.tsx), practice/, blueprint/, cheatsheet/ (their page components)
  src/labs/          interactive labs: arch, dist, dblab, scale, cloud
  src/components/    UI building blocks (Layout, Markdown, CodeBlock, Editor, Quiz, ThinkingGuide, brand/...)
  src/pages/         routes (all React.lazy in App.tsx): dashboard, roadmap, lesson, stories, practice,
                     blueprints, cheatsheets, thinking, projects, challenges, labs, gallery, glossary, reference,
                     search, review, playground, settings
  src/store/         zustand progress store (persisted; storiesDone, practiceDone, lessons, quizzes...)
  src/lib/           runner client, search index, SRS, storage-key migration, scroll restoration, dialogs
  scripts/           verify-content.ts (real Go), check-stories.ts, check-extras.ts, check-scene-layout.ts,
                     list-story-refs.ts, gen-lesson-index.ts, smoke.mjs, check-links.ts, validate-snippets.ts
docs/                specs, content guides, interactive content guide, design language, brand, operations, status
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
cd web && node scripts/check-extras.ts [area] [id]      # practice | blueprints | cheatsheets | thinking | lessons
cd web && node scripts/check-scene-layout.ts --strict   # overlaps in all 1,186 scenes (engine geometry)
cd web && node scripts/list-story-refs.ts               # every story-step reference with its target step title
cd web && node scripts/gen-lesson-index.ts            # regenerate src/content/generated/* after adding or changing lessons (--check in CI)
cd web && npx tsc -b                                  # type-check app, vite config and web/scripts (tsconfig.scripts.json)
```
CI: `.github/workflows/ci.yml` (tsc, build, index check, story/extras validators with thinking guides required,
scene-layout lint, lab tests, verify-content, `go test` for server and examples, `-race`; the server job lifts Ubuntu's AppArmor userns restriction so bwrap works) and `links.yml`
(weekly, non-blocking link check). `pages.yml` publishes the static build to
https://twilighty-abhi.github.io/design-with-machines-lab/ on pushes to `main` that touch `web/`.

## Rules
- Interactive content (stories, practice, blueprints, cheatsheets, thinking): follow
  `docs/INTERACTIVE-CONTENT-GUIDE.md`. Text is original (never copy an unlicensed source, D-023); Go excerpts are
  not run, so they must parse and each links a lesson that runs the idea for real (D-024). Every lesson and story
  needs a `thinking` guide (D-026). Story-step references are 0-based; after inserting a step, re-check references
  with `list-story-refs.ts` (D-027). New content must pass `check-stories`, `check-extras` and
  `check-scene-layout --strict`.
- Motion (D-028): time-based, interruptible tweens; no React render per animation frame; reserve layout space so
  changing values never move a scene; reduced motion instant. Measure frame timing before/after engine changes.
- Public repo: keep private host names, SSH aliases, IPs and personal details out of committed files.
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

## Folder ownership during parallel work (historical: the original Go track build)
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

## Track B ownership (spec 02, historical)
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

## Interactive content ownership (use for future parallel waves, D-031)
| Area | Owner |
|---|---|
| `web/src/types/*`, `stories/catalog.ts`, `thinking/ids.ts`, `App.tsx` routes, `Layout.tsx` menu, validators | lead |
| `web/src/viz/scene/{engine,iso,glyphs,packets,icons,format}.ts`, `scene.css`, `SceneStage.tsx` | scene-engine owner |
| `viz/scene/Player.tsx`, `chapters.ts`, `pages/StoryPage.tsx`, `pages/Stories.tsx` | stories-UI owner |
| `viz/practice|blueprint|cheatsheet/**`, their pages and `load.ts` files | practice/blueprint/cheatsheet-UI owner |
| `content/stories/<id>.ts` | content agents, disjoint sets of ids |
| `content/practice/`, `content/blueprints/`, `content/cheatsheets/<part>.ts` | content agents, disjoint files |
| `content/lessons/**` thinking guides | content agents, disjoint batches of lesson files |

