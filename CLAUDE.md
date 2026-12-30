# CLAUDE.md

Read `AGENTS.md` first: it is the source of truth for layout, commands, rules and ownership.
Then `DECISIONS.md` (why things are the way they are; D-022 to D-031 cover stories, practice, blueprints,
cheatsheets, thinking guides, motion, brand, hosting and parallel work) and `docs/STATUS.md` (what is done, what
is next, known issues).

Where to look for a task:
- Lessons: `docs/CONTENT-GUIDE.md`, `docs/SD-CONTENT-GUIDE.md`.
- Stories, practice, blueprints, cheatsheets, thinking guides: `docs/INTERACTIVE-CONTENT-GUIDE.md`.
- Building, verifying, releasing, deploying the full app: `docs/OPERATIONS.md`.
- Look and feel: `docs/DESIGN.md`, `docs/brand.md`.

Quick reminders:
- Target Go is the pinned toolchain at `toolchain/go` (go1.27.5). Use it, not a system Go. The code runner,
  `verify-content.ts` and `smoke.mjs` need Linux.
- Before merging: `cd web && npx tsc -b && npm run build`, `node scripts/check-stories.ts`,
  `node scripts/check-extras.ts`, `node scripts/check-scene-layout.ts --strict`, lab tests, and
  `node scripts/verify-content.ts` for lesson code. CI runs all of these.
- Interactive content is original and Go-grounded; never copy an unlicensed source. Story-step references are
  0-based; re-check them after inserting a step (`node scripts/list-story-refs.ts`).
- Small Conventional Commits on a branch, then a pull request; merge only when CI is green and the user asked.
  No AI attribution lines in commits or PRs. `tracker/` is the pre-GitHub archive.
- Remote: github.com/twilighty-abhi/design-with-machines-lab (renamed from go-academy on 2026-12-30). Public,
  MIT licensed: keep private host names and personal details out of committed files. Push only when the user asks.
