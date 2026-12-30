# Decisions

Architecture and product decisions, newest last. Each entry: context → decision → consequences.

## D-001 Stack: Vite + React + TypeScript SPA, served by a small Go server
- **Context**: single-user, local-first learning app (spec 01 §13 suggests Next.js). Code must really run.
- **Decision**: Vite + React 19 + TS + Tailwind v4 for the UI (`web/`); a stdlib-only Go server (`server/`)
  serves the built SPA and the code-execution API. No Next.js: nothing needs SSR, and a Node server process
  would add moving parts with no benefit.
- **Consequences**: one binary to run (`server`), plus `vite` in dev with `/api` proxied.

## D-002 Real Go execution via a sandboxed local runner, not WASM
- **Context**: spec requires real execution with isolation, timeouts and resource limits. Compiling Go in the
  browser (gc toolchain to WASM) is ~100 MB+ and slow; the Go Playground API would send code to a third party.
- **Decision**: the server runs `go build` on a pinned Go toolchain (`toolchain/go`, go1.27.5, sha256-verified),
  then executes the binary under **bubblewrap** (no network namespace, read-only root, private /tmp, no secrets
  in env) with `prlimit` CPU/memory/process limits and a wall-clock timeout. Tests run the same way via `go test -c`.
- **Consequences**: requires Linux + bwrap. The runner is behind an interface so WASM or a remote sandbox can
  replace it later. UI labels every example as "Runs real Go" vs "Conceptual simulation".

## D-003 Content is typed data, separate from UI
- `web/src/types/content.ts` + `viz.ts` define the schema. Lessons are plain TS objects in `web/src/content/`.
  Relative imports in content use `.ts` extensions so Node (type stripping) can load content directly.
- A lesson's roadmap status is *derived*: `ready` iff its content is registered. Nothing is marked complete by hand.

## D-004 Content is verified against real Go
- `web/scripts/verify-content.ts` compiles + vets + runs every runnable example, predict-the-output question and
  exercise solution against Go 1.27.5, checks exact outputs, and warns if a starter already passes.

## D-005 Visualizations: one registry, shared kit, explicit fidelity
- `VizSpec { kind, props }` → lazily loaded component (`web/src/viz/index.tsx`). All share `viz/kit.tsx`
  (frame, stepper controls, legend, fidelity badge). Every viz declares **Exact Go behavior** or **Conceptual model**.
- Exec traces are hand-authored per lesson and must match the real program's behavior.

## D-006 Fixed entity visual language
- One color + one shape per entity (var, pointer, function, heap, goroutine, channel, lock, interface, request,
  DB), defined as CSS tokens in `web/src/index.css`, used by every viz. Never color-only: shapes/labels too.

## D-007 Local persistence with zustand + localStorage, sync-ready
- Progress, quiz attempts, exercise results, bookmarks, revision flags, SRS schedule, streak, time-on-lesson
  (active, visible-tab time only) are stored in one versioned zustand store. The persistence layer is a single
  adapter so cloud sync can be added later.

## D-008 No artificial locking
- All lessons are open. The roadmap shows prerequisites as recommendations.

## D-009 Honest status for unfinished content
- Levels 2–7 have full structure (modules, lesson outlines, objectives) and a written content plan, shown as
  "Planned" in the UI. Planned lessons open an outline page, never a fake lesson.

## D-010 Parallel implementation with folder ownership
- At the user's request phases run in parallel via agents. Ownership is by folder (see AGENTS.md) to avoid
  conflicts; contracts (`types/`, `viz/kit.tsx`, `viz/index.tsx`, `content/index.ts`) are owned by the lead.

## D-011 Target Go 1.27
- Latest stable at build time is go1.27.5 (go.dev/VERSION, 2026-12-23). Release notes saved in
  `docs/go1.27-release-notes.txt`. Notable for the course: generic methods (1.27); per-iteration loop vars and
  range-over-int (1.22); range-over-func (1.23); Swiss-table maps (1.24).

## D-012 Track B curriculum is ours to design (queued)
- Spec 02 refers to an "accompanying course specification" with eight levels that was never provided. We will
  design eight Track B levels from the outline in spec 02 §1 and record the structure here when work starts.

## D-013 AppArmor exception for bwrap (Ubuntu 24.04+)
- **Context**: `kernel.apparmor_restrict_unprivileged_userns=1` blocks bwrap's user namespaces.
- **Decision** (approved by the user, 2026-12-23): install `/etc/apparmor.d/go-academy-bwrap`, granting `userns`
  only to `/usr/bin/bwrap` (`scripts/apparmor-bwrap.sh`). Rejected: disabling the sysctl globally; a WASI
  fallback (single-threaded, diverges from real Go behavior).
- **Hardening found while enabling it**: bwrap's root tmpfs is writable → `--remount-ro /`; bwrap injects `PWD`
  → stripped by the in-sandbox helper; cold-cache compiles overflow the 16 MiB /tmp → compile temp dir moved
  to the per-job directory.

## D-014 Verification is scripted, not manual
- `verify-content.ts` (real Go), `check-links.ts` (URLs + anchors), `server` tests (sandbox escapes),
  `scripts/smoke.mjs` (browser flow). A lesson ships only when all pass.

## D-015 Track B reuses the lesson schema
- System design lessons are `Lesson` objects with optional sections (`architecture`, `tradeoffs`,
  `failureExperiment`, `production`, `realWorld`, `goConnection`, `moreVisuals`) rendered in the spec 02 §10
  order (intuition → visual → fundamentals → architecture → trade-offs → Go implementation → failure
  experiment → production). One engine, one progress model, one verifier for both tracks.
- Every SD lesson's "practical implementation" is a real, runnable Go program, and exercises are graded by
  real Go tests — this is the explicit bridge between the tracks (plus `goConnection` links).

## D-016 Labs are simulations with written assumptions
- Architecture designer, distributed systems, database internals, scalability and cloud labs live in
  `web/src/labs/*`, each usable as a full page (`/labs/:id`) and as an embeddable `VizSpec` kind inside lessons.
- All are deterministic (seeded) where randomness is involved, carry a "Conceptual model" badge and an
  assumptions panel, and never present synthetic metrics as benchmarks. The architecture validator is a set of
  explained heuristics, labeled as such — not a proof that a design works.

## D-017 Design challenges are answer-first
- Each of the 14 parts is answered by the learner before its reference unlocks (stored in progress);
  references are presented as one reasonable design with trade-offs, never "the answer".

## D-018 Track C is a project path
- Production System Engineering is an ordered set of stages of combined projects (`tracks.ts` `prodStages`,
  `projects-prod.ts`), each citing both Go and system design lessons.

## D-019 Race mode runs in a cgroup scope, not under RLIMIT_AS
- **Context**: lessons on data races need `go run -race` / `go test -race`. gcc and libc6-dev are now installed.
  The run sandbox bounds memory with RLIMIT_AS = 1 GiB, but a race binary (ThreadSanitizer) maps ~100 TiB of
  shadow address space: measured, it segfaults at start under **any** RLIMIT_AS from 1 GiB to 128 TiB, and under
  any RLIMIT_DATA from 64 MiB to 128 TiB (TSan's mappings are private and writable, so DATA counts them too).
- **Decision**: race mode is opt-in per request (`race: true`). The binary is built with `CGO_ENABLED=1 -race`
  and linked **statically** (`-linkmode=external -extldflags=-static`, `-tags=netgo,osusergo`), so the run sandbox
  stays exactly as before (only `/prog`); only the compile sandbox gains a read-only `/usr` for gcc. The run drops
  RLIMIT_AS and instead executes bwrap inside `systemd-run --user --scope` with `MemoryMax=768M`,
  `MemorySwapMax=0`, `TasksMax=64`, `CPUQuota=200%`, `OOMPolicy=continue`; every other limit is unchanged. At most
  two race jobs run at once. A startup probe runs a racy program through this exact path and must see exit 66 and
  a report; otherwise race mode is off (`/api/health` `race:false`, requests get 503). Never a race run without
  the cgroup.
- **Rejected**: RLIMIT_DATA (measured, kills TSan like AS does); no memory limit with only GOMEMLIMIT, fewer tasks
  and a shorter timeout (GOMEMLIMIT is a soft GC target and does not cover TSan's shadow memory, so a memory bomb
  could take the machine's RAM within the timeout); dynamic linking with libc bind-mounted into the run sandbox
  (more host files visible to user code, for no gain).
- **Consequences**: race mode needs a systemd user manager with memory delegation (Ubuntu default). A race run
  costs ~3× the RSS of its heap, so a 768 MiB cap leaves ~240 MiB of heap (measured). `GORACE=atexit_sleep_ms=0`
  removes the race runtime's 1 s exit sleep. Course content can mark examples and test exercises with `race`
  (and examples with `expectRace`), and `verify-content` builds those with `-race`.

## D-020 The public website is a static build without the runner
- **Decision**: GitHub Pages serves a separate build (`npm run build:pages`, `STATIC_SITE` in `web/src/lib/site.ts`).
  It never calls `/api`; Run and Check become links to the install steps, solutions are not gated behind an attempt,
  and a lesson completes on its quiz alone. `404.html` is a copy of `index.html`, so deep links load the app.
- **Why**: Pages cannot run a server, and the sandbox is not meant to be exposed to the internet (SECURITY.md).
- **Consequences**: deep links return HTTP 404 with a working page. Use `<Link>` or `withBase()` for in-app links,
  since the site lives under `/go-academy/`. Progress on the website and in a local install is separate.

## D-021 Renamed to Design with Machines Lab
- **Context**: the project started as a Go course, but it now spans three tracks (Go, system design, production
  engineering) and a new Stories section of step-through animated system stories. "Go Academy" no longer described it.
- **Decision** (requested by the user, 2026-12-30): the product is **Design with Machines Lab** ("DwM Lab" only where
  space is very tight). The GitHub repository is now `twilighty-abhi/design-with-machines-lab`, so the Pages site
  moves to `/design-with-machines-lab/` (supersedes the base path in D-020). Older entries keep the old name.
- **Consequences**: browser storage keys moved from the `go-academy:` prefix to `dwm-lab:`. `lib/storageKeys.ts`
  copies a learner's old progress and reading preferences to the new key once, and the pre-paint script in
  `index.html` reads either. Still on the old prefix, on purpose: the architecture lab's saved designs
  (`labs/arch/io.tsx`, internal keys; *update 2026-12-30: these were migrated to `dwm-lab:arch:*` too, via
  `renamedKey`*) and the AppArmor profile `go-academy-bwrap`, which is installed on existing
  machines and must keep its name for the documented undo command. The Go module stays `golearn` and the spec
  file names stay as they are. Old GitHub URLs redirect to the renamed repository; the old Pages URL does not.

## D-022 Stories: step-through scenes as data, one isometric engine
- **Context**: the user wanted the teaching style of an interactive course where every idea is an animated diagram
  you step through (problem, fix, case, recap), with live numbers and moving requests.
- **Decision**: a story is TypeScript data (`web/src/types/story.ts`): steps with short text, a callout, a "what
  changed" list, metrics and a `Scene` (entities on a flat board, links, packet flows). One renderer,
  `web/src/viz/scene/engine.ts`, draws every scene as isometric SVG and animates it imperatively in a single
  `requestAnimationFrame` loop (no React render per frame). Stories, practice items and blueprints all use it.
  Stories live in `content/stories/<id>.ts` with a slim `catalog.ts`; each loads as its own chunk.
- **Consequences**: content authors never write animation code; the engine owns motion quality, label
  placement and accessibility (reduced motion shows static flow arrows). Contract changes must stay additive
  because 88 stories, 38 practice items and 6 blueprints depend on it.

## D-023 Third-party course used only as a coverage checklist
- **Context**: the user asked that everything taught at designed-to-scale.vercel.app (Dilum Sanjaya) be included.
  That course has no open licence.
- **Decision**: its topics, steps, practice, blueprints and cheatsheets were used only as a checklist of concepts
  to cover. Every sentence, scenario, number, title, layout and line of code here is written fresh; we cover the
  same concepts and more, grounded in Go.
- **Consequences**: do not copy or closely paraphrase that course (or any other unlicensed source) when extending
  content. Coverage was audited step by step against its 445 steps (all 40 topics have a story).

## D-024 System design content is grounded in Go
- **Decision**: stories, practice items, blueprints and cheatsheets use Go services as their running example and
  carry short Go excerpts. Excerpts are not executed (they often omit helpers), so they must parse with
  `gofmt -e` and each links a lesson whose code does run through the sandbox. A "Inside a Go service" story part
  and Go-specific incidents (goroutine leaks, pool exhaustion, GC latency) exist on purpose.
- **Consequences**: real execution stays in lessons (D-014); interactive content is labelled as a conceptual model
  (`modelNote`), with illustrative numbers.

## D-025 Practice, Blueprints and Cheatsheets as data kinds
- **Decision**: three more content kinds with their own contracts (`types/practice.ts`, `blueprint.ts`,
  `cheatsheet.ts`) and pages: practice items (incident, spot, drill, quiz) reuse scenes for outcomes; blueprints
  grow one product architecture stage by stage; cheatsheets are one printable page per story part. Progress for
  practice is `practiceDone` in the store (an incident counts on the first pick, a drill when at least half its
  answers are in range, a spot or quiz when finished).
- **Consequences**: when a story is added, its part's cheatsheet gains a section and the part's quick check (or a
  `check-<part>-2`) gains a question.

## D-026 Every lesson and story teaches how to think
- **Context**: the user wanted the reasoning process made visible, not only facts.
- **Decision**: `ThinkingGuide` (model, questions, approach, rules of thumb, misconceptions, toolkit model ids) is
  present on all 487 lessons and all stories; stories also have 2–4 predict-before-you-look prompts. The Thinking
  toolkit (`/thinking`) explains 31 mental models whose ids are fixed in `content/thinking/ids.ts`.
- **Consequences**: new lessons and stories need a guide (`REQUIRE_THINKING=1` on the validators). Model ids are
  referenced from content, so they are never renamed; add new ones instead.

## D-027 Interactive content is validated by scripts, including layout
- **Decision**: `check-stories.ts`, `check-extras.ts` and `check-scene-layout.ts` validate schema, references,
  Go excerpts, thinking guides and the geometry of all 1,186 scenes (overlapping glyphs, labels, tags, wires
  through boxes) using the engine's own projection. All three run in CI; layout runs `--strict`. Story-step
  references in data are 0-based; `list-story-refs.ts` lists them with their target step titles, because an
  in-range but wrong step cannot be caught automatically.
- **Consequences**: inserting a step into a story requires re-checking references elsewhere
  (docs/INTERACTIVE-CONTENT-GUIDE.md).

## D-028 Motion rules for animated visuals
- **Decision**: motion is time-based and interruptible: every entity, link and label has its own tween clock,
  glides and the camera continue from their current position and velocity, flows keep their timing across steps,
  long frame gaps (background tabs) are treated as pauses, and nothing re-renders React per frame (engine and
  `viz/motion.tsx` write to the DOM directly and skip unchanged values). Labels are de-collided at runtime.
  Layout around animated content reserves space so values changing width never move the scene (metric strips,
  gauges, step rails). Reduced motion (OS or in-app) is instant everywhere. Architecture diagrams show
  illustrative live traffic by default (labelled; off under reduced motion), a deliberate exception to "animate
  only to show change" (docs/DESIGN.md).
- **Consequences**: measure frame timing (p95 ≤ 20 ms, no long tasks during playback, including at 4× CPU
  throttling) before and after changing engine or motion code.

## D-029 Brand: Nibble the mouse engineer
- **Decision**: the mascot is Nibble (a mouse engineer with a hard hat and a power-plug tail, four poses) and the
  logo is Nibble's head on an accent tile plus the wordmark; a simplified mark is used below 28 px and as the
  favicon. Details and do/don't: `docs/brand.md`. Public images are generated from the components.

## D-030 Hosting and release flow
- **Decision**: two deployments. (1) The full app with real Go execution runs on the maintainer's own Linux host,
  served by the Go server on `127.0.0.1:8790` and exposed only inside a private Tailscale network with
  `tailscale serve` (host names are kept out of this public repo). (2) GitHub Pages serves the static build
  without the runner (D-020). Changes go branch → pull request → CI green → merge to `main`; merging redeploys
  Pages; the host is updated by pulling `main`, building and restarting the server. Steps: `docs/OPERATIONS.md`.
- **Consequences**: the host's server currently runs as a plain background process (not a service) and does not
  survive a reboot; see OPERATIONS for the restart command and the open item to make it a service.

## D-031 Large changes are done by parallel agents with contracts first
- **Decision** (extends D-010): for big content or UI waves the lead first writes the contracts (types, catalog
  entries, validators, routes and menu entries), then many agents work at once on disjoint files, each validating
  its own output; only the lead commits, in small Conventional Commits, after re-running the validators. Shared
  files (`App.tsx`, `Layout.tsx`, `catalog.ts`, `search.ts`, `progress.ts`, `engine.ts`) are edited by one owner at a
  time or by the lead.
- **Consequences**: briefs must name exact file ownership; cross-area bugs are reported to the lead rather than
  fixed in someone else's files.

